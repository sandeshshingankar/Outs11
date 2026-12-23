import { readObject, throttle } from '@/lib/request-guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  commitFirestoreDocWriteDetailed,
  fetchFirestoreDocAsUser,
  verifyBearerFirebaseUser,
} from '@/lib/server-auth';
import { findPayuOrdersForRecord, refundPayuTransaction } from '@/lib/payu-server';
import { recordTrackedOrderRefund, UpiOrderPurpose } from '@/lib/upi-gateway';

const PAID_FUNDING_STATUSES = new Set(['verified', 'dev_mock_paid', 'sandbox_paid']);
const REFUNDED_STATUSES = new Set([
  'refunded',
  'refund_processing',
  'dev_mock_refunded',
  'sandbox_refunded',
]);

/**
 * Authorizes owner/admin task cancellation, prevents duplicate cancellations/refunds,
 * and initiates/records any eligible full refund (₹0 cancellation fee before performer selection).
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user || !user.emailVerified) {
    return NextResponse.json(
      { error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  if (!id || !/^[a-zA-Z0-9_\-]+$/.test(id)) {
    return NextResponse.json(
      { error: 'INVALID_ID', message: 'Valid listing ID is required.' },
      { status: 400 }
    );
  }

  try {
    const limited = throttle(user.uid, 'cancel', 12);
    if (limited) return limited;
    const input = await readObject(req);
    if (input instanceof Response) return input;
    const body = input as {
      reason?: string;
      purpose?: UpiOrderPurpose;
    };

    const reason = (body.reason || 'Cancelled by owner').trim().slice(0, 300) || 'Cancelled by owner';

    const listing = await fetchFirestoreDocAsUser('listings', id, user.rawToken);
    if (!listing) {
      return NextResponse.json(
        { error: 'NOT_FOUND', message: 'Listing not found or access denied.' },
        { status: 404 }
      );
    }

    const ownerId = String(listing.ownerId || '');
    if (ownerId !== user.uid && !user.isAdmin) {
      return NextResponse.json(
        { error: 'FORBIDDEN', message: 'Only the task owner can cancel this listing.' },
        { status: 403 }
      );
    }

    const currentStatus = String(listing.status || 'open');
    const currentFundingStatus = String(listing.fundingStatus || 'unpaid');
    const fundingGateway = String(listing.fundingGateway || 'none');
    const fundingOrderId = listing.fundingOrderId ? String(listing.fundingOrderId) : undefined;
    const fundingPaymentId = listing.fundingPaymentId ? String(listing.fundingPaymentId) : undefined;
    const customerTotalPaise = Number(listing.customerTotalPaise || 0);

    // Prevent duplicate cancellation
    if (currentStatus === 'cancelled') {
      return NextResponse.json(
        {
          error: 'ALREADY_CANCELLED',
          message: 'This task has already been cancelled.',
          fundingStatus: currentFundingStatus,
        },
        { status: 409 }
      );
    }

    if (currentStatus === 'completed' || currentStatus === 'closed') {
      return NextResponse.json(
        {
          error: 'ALREADY_COMPLETED',
          message: 'Completed or closed tasks cannot be cancelled directly.',
        },
        { status: 409 }
      );
    }

    // Ongoing tasks with a selected performer must route through the transaction cancellation/dispute workflow
    if (currentStatus === 'in_progress') {
      return NextResponse.json(
        {
          error: 'REQUIRES_TRANSACTION_WORKFLOW',
          message:
            'A performer is already assigned to this task. Cancel or raise a dispute inside Orders.',
        },
        { status: 409 }
      );
    }

    // Prevent duplicate refund if refund already initiated
    if (REFUNDED_STATUSES.has(currentFundingStatus)) {
      return NextResponse.json(
        {
          error: 'REFUND_ALREADY_INITIATED',
          message: 'A refund has already been processed or initiated for this task.',
          fundingStatus: currentFundingStatus,
        },
        { status: 409 }
      );
    }

    const wasFunded = PAID_FUNDING_STATUSES.has(currentFundingStatus) && customerTotalPaise > 0;

    if (!wasFunded) {
      const commitUnfunded = await commitFirestoreDocWriteDetailed({
        docPath: `listings/${id}`,
        mode: 'update',
        idToken: user.rawToken,
        fields: {
          status: 'cancelled',
          isPublic: false,
          isPaused: false,
        },
        updateMaskFields: ['status', 'isPublic', 'isPaused', 'updatedAt'],
        serverTimestampFields: ['updatedAt'],
      }).catch(() => ({ ok: false }));

      return NextResponse.json({
        allowed: true,
        committedOnServer: commitUnfunded.ok,
        listingId: id,
        nextStatus: 'cancelled',
        isPublic: false,
        wasFunded: false,
        nextFundingStatus:
          currentFundingStatus === 'not_required' ? 'not_required' : currentFundingStatus,
        cancellationFeePaise: 0,
        refundStatus: 'not_required',
        refundAmountPaise: 0,
        noAdminApprovalRequired: true,
        message: 'Task cancelled with ₹0 cancellation fee.',
      });
    }

    const isPayuFunded = fundingGateway === 'payu_test' || fundingGateway === 'payu_live';
    if (isPayuFunded) {
      const payuOrders = await findPayuOrdersForRecord('listing', id);
      const paidOrder = payuOrders.find(
        (o) => o.status === 'paid' || o.status === 'refund_processing' || o.status === 'refunded'
      );
      if (!paidOrder) {
        return NextResponse.json(
          {
            error: 'PAYU_ORDER_NOT_FOUND',
            committedOnServer: false,
            message: 'No matching PayU payment record was found to refund.',
          },
          { status: 404 }
        );
      }

      const refundOutcome = await refundPayuTransaction({
        order: paidOrder,
        reason,
      });

      if (refundOutcome.alreadyRefunded) {
        return NextResponse.json(
          {
            error: 'DUPLICATE_REFUND_BLOCKED',
            message: refundOutcome.message,
            fundingStatus: refundOutcome.refundStatus,
            refundId: refundOutcome.refundId,
          },
          { status: 409 }
        );
      }

      if (!refundOutcome.ok) {
        return NextResponse.json(
          {
            error: 'REFUND_FAILED',
            committedOnServer: false,
            message: refundOutcome.message,
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        allowed: true,
        committedOnServer: false,
        listingId: id,
        nextStatus: 'cancelled',
        isPublic: false,
        wasFunded: true,
        nextFundingStatus: refundOutcome.refundStatus,
        cancellationFeePaise: 0,
        refundStatus: refundOutcome.refundStatus,
        refundId: refundOutcome.refundId,
        refundAmountPaise: refundOutcome.refundAmountPaise,
        noAdminApprovalRequired: true,
        message: refundOutcome.message,
      });
    }

    const isRazorpayFunded =
      fundingGateway === 'razorpay_test' ||
      fundingGateway === 'razorpay_live' ||
      Boolean(fundingPaymentId?.startsWith('pay_')) ||
      Boolean(fundingOrderId?.startsWith('order_'));

    if (isRazorpayFunded) {
      return NextResponse.json(
        {
          error: 'PAYMENTS_UNAVAILABLE',
          committedOnServer: false,
          message:
            'This older payment needs manual review. Contact Support with the transaction ID. Allow up to 8 working hours for payment verification. Refund timing is separate.',
        },
        { status: 503 }
      );
    }

    const refundOutcome = await recordTrackedOrderRefund({
      purpose: 'listing',
      recordId: id,
      orderId: fundingOrderId,
      fallbackFundingGateway:
        fundingGateway !== 'none'
          ? fundingGateway
          : currentFundingStatus === 'dev_mock_paid'
            ? 'dev_mock'
            : currentFundingStatus === 'sandbox_paid'
              ? 'upi_gateway_sandbox'
              : 'upi_gateway',
      fallbackAmountPaise: customerTotalPaise,
      reason,
    });

    if (refundOutcome.alreadyRefunded) {
      return NextResponse.json(
        {
          error: 'DUPLICATE_REFUND_BLOCKED',
          message: refundOutcome.message,
          fundingStatus: refundOutcome.refundStatus,
          refundId: refundOutcome.refundId,
        },
        { status: 409 }
      );
    }

    return NextResponse.json({
      allowed: true,
      committedOnServer: false,
      listingId: id,
      nextStatus: 'cancelled',
      isPublic: false,
      wasFunded: true,
      nextFundingStatus: refundOutcome.refundStatus,
      cancellationFeePaise: 0,
      refundStatus: refundOutcome.refundStatus,
      refundId: refundOutcome.refundId,
      refundAmountPaise: refundOutcome.refundAmountPaise,
      noAdminApprovalRequired: true,
      message: refundOutcome.message,
    });
  } catch {
    return NextResponse.json(
      { error: 'CANCEL_ERROR', message: 'Could not process cancellation request.' },
      { status: 500 }
    );
  }
}
