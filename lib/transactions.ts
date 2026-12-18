export const TRANSACTION_STATES = [
  'Draft',
  'Open for Applications',
  'Performer Selected',
  'Awaiting Payment',
  'Payment Verified',
  'In Progress',
  'Work Submitted',
  'Under Review',
  'Revision Requested',
  'Completed',
  'Payout Processing',
  'Settled',
  'Cancelled',
  'Refund Processing',
  'Refunded',
  'Disputed',
] as const;

export type TransactionState = (typeof TRANSACTION_STATES)[number];

export interface TransactionHistoryEntry {
  state: TransactionState;
  actorId: string;
  actorName: string;
  note: string;
  timestamp: string;
}

export const ALLOWED_TRANSITIONS: Record<TransactionState, TransactionState[]> = {
  Draft: ['Open for Applications', 'Cancelled'],
  'Open for Applications': ['Performer Selected', 'Cancelled'],
  'Performer Selected': ['Awaiting Payment', 'In Progress', 'Cancelled'],
  'Awaiting Payment': ['Payment Verified', 'In Progress', 'Cancelled', 'Disputed'],
  'Payment Verified': ['In Progress', 'Refund Processing', 'Cancelled', 'Disputed'],
  'In Progress': ['Work Submitted', 'Disputed', 'Refund Processing', 'Cancelled'],
  'Work Submitted': ['Under Review', 'Revision Requested', 'Completed', 'Disputed'],
  'Under Review': ['Revision Requested', 'Completed', 'Disputed'],
  'Revision Requested': ['Work Submitted', 'In Progress', 'Disputed'],
  Completed: ['Payout Processing', 'Settled', 'Disputed'],
  'Payout Processing': ['Settled', 'Disputed'],
  Settled: [],
  Cancelled: [],
  'Refund Processing': ['Refunded', 'Disputed'],
  Refunded: [],
  Disputed: ['Completed', 'Refund Processing', 'Refunded', 'Settled', 'Cancelled'],
};

export type ActorRole = 'customer' | 'provider' | 'admin';

export function canTransitionTransaction(params: {
  from: TransactionState;
  to: TransactionState;
  role: ActorRole;
  isFreePartner?: boolean;
  isDevMock?: boolean;
  hasVerifiedPaymentProof?: boolean;
}): { ok: boolean; reason?: string } {
  const { from, to, role, isFreePartner, isDevMock, hasVerifiedPaymentProof } = params;
  if (from === to) {
    return { ok: false, reason: 'Transaction is already in this state.' };
  }

  const allowed = ALLOWED_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    return { ok: false, reason: `Cannot transition from "${from}" to "${to}".` };
  }

  if (role === 'admin') {
    return { ok: true };
  }

  // Only verified payment verification / webhook or admin can move Awaiting Payment -> Payment Verified.
  // Development mock and sandbox checkouts NEVER mark a transaction as Payment Verified.
  if (from === 'Awaiting Payment' && to === 'Payment Verified') {
    if (!hasVerifiedPaymentProof) {
      return {
        ok: false,
        reason: 'Payment verification requires a verified payment gateway signature.',
      };
    }
    if (role !== 'customer') {
      return {
        ok: false,
        reason: 'Only the paying customer or an admin can apply verified payment confirmation.',
      };
    }
  }

  // Awaiting Payment -> In Progress directly is permitted in dev/sandbox mock mode OR right after verified proof
  if (from === 'Awaiting Payment' && to === 'In Progress') {
    if (!isFreePartner && !hasVerifiedPaymentProof) {
      return {
        ok: false,
        reason: 'Paid engagements must complete payment checkout before work starts.',
      };
    }
    if (role !== 'customer') {
      return {
        ok: false,
        reason: 'Only the paying customer or an admin can complete checkout.',
      };
    }
  }

  // Free partner meetups can move Performer Selected -> In Progress or cancel from In Progress without payment
  if (from === 'Performer Selected' && to === 'In Progress' && !isFreePartner) {
    return {
      ok: false,
      reason: 'Paid engagements must complete Awaiting Payment and Payment Verified before work starts.',
    };
  }
  if (from === 'In Progress' && to === 'Cancelled' && !isFreePartner) {
    return {
      ok: false,
      reason: 'Paid engagements in progress must use Refund Processing or Raise Dispute instead of direct cancellation.',
    };
  }

  // Only customer or admin can approve completion or request revision
  if ((to === 'Completed' || to === 'Revision Requested' || to === 'Under Review') && role !== 'customer') {
    return { ok: false, reason: 'Only the task/session customer or an admin can review or approve completion.' };
  }

  // Only provider or admin can submit work
  if (to === 'Work Submitted' && role !== 'provider') {
    return { ok: false, reason: 'Only the selected performer or tutor can submit work.' };
  }

  // Payout settlement requires admin; refund completion requires admin unless dev_mock refund testing
  if (to === 'Payout Processing' || to === 'Settled') {
    return { ok: false, reason: 'Payout settlement is handled by platform operations.' };
  }
  if (to === 'Refunded' && !isDevMock) {
    return { ok: false, reason: 'Real refund completion is handled by platform operations / payment webhooks.' };
  }

  return { ok: true };
}

export function getStateStepIndex(state: TransactionState): number {
  const happyPath: TransactionState[] = [
    'Draft',
    'Open for Applications',
    'Performer Selected',
    'Awaiting Payment',
    'Payment Verified',
    'In Progress',
    'Work Submitted',
    'Under Review',
    'Completed',
    'Payout Processing',
    'Settled',
  ];
  const idx = happyPath.indexOf(state);
  if (idx >= 0) return idx;
  if (state === 'Revision Requested') return 7;
  return -1;
}
