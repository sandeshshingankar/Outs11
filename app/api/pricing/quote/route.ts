import { readObject } from '@/lib/request-guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  calculateCommissionQuote,
  formatInrFromPaise,
  inrToPaise,
  PricingModule,
  validateMarketplaceCompliance,
} from '@/lib/commission';
import { signHmacPayload } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  try {
    const input = await readObject(req);
    if (input instanceof Response) return input;
    const body = input as {
      module?: PricingModule;
      baseAmountInr?: number;
      baseAmountPaise?: number;
      days?: number;
      textForComplianceCheck?: string;
    };

    const allowedModules: PricingModule[] = ['Tasks', 'Learn', 'Partner', 'Ads'];
    if (!body.module || !allowedModules.includes(body.module)) {
      return NextResponse.json({ error: 'INVALID_MODULE', message: 'Unsupported service.' }, { status: 400 });
    }
    const mod = body.module;

    if (body.textForComplianceCheck) {
      const compliance = validateMarketplaceCompliance(body.textForComplianceCheck);
      if (!compliance.allowed) {
        return NextResponse.json(
          { error: 'COMPLIANCE_BLOCKED', message: compliance.reason },
          { status: 400 }
        );
      }
    }

    const baseAmountPaise =
      typeof body.baseAmountPaise === 'number'
        ? Math.max(0, Math.round(body.baseAmountPaise))
        : inrToPaise(Number(body.baseAmountInr || 0));

    const quote = calculateCommissionQuote({
      module: mod,
      baseAmountPaise,
      days: body.days,
    });

    const quoteToken = signHmacPayload({
      module: quote.module,
      baseAmountPaise: quote.baseAmountPaise,
      customerFeePaise: quote.customerFeePaise,
      providerFeePaise: quote.providerFeePaise,
      customerTotalPaise: quote.customerTotalPaise,
      providerPayoutPaise: quote.providerPayoutPaise,
      platformRevenuePaise: quote.platformRevenuePaise,
      gstPaise: quote.gstPaise,
      exp: Date.now() + 30 * 60 * 1000,
    });

    return NextResponse.json({
      quote,
      formatted: {
        base: formatInrFromPaise(quote.baseAmountPaise),
        customerFee: formatInrFromPaise(quote.customerFeePaise),
        providerFee: formatInrFromPaise(quote.providerFeePaise),
        customerTotal: formatInrFromPaise(quote.customerTotalPaise),
        providerPayout: formatInrFromPaise(quote.providerPayoutPaise),
        platformRevenue: formatInrFromPaise(quote.platformRevenuePaise),
        gst: formatInrFromPaise(quote.gstPaise),
      },
      quoteToken,
    });
  } catch {
    return NextResponse.json(
      { error: 'INVALID_REQUEST', message: 'Could not compute pricing quote.' },
      { status: 400 }
    );
  }
}
