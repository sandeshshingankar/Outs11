export type PricingModule = 'Tasks' | 'Learn' | 'Partner' | 'Ads';

export interface CommissionQuote {
  module: PricingModule;
  baseAmountPaise: number;
  customerFeePaise: number;
  providerFeePaise: number;
  customerTotalPaise: number;
  providerPayoutPaise: number;
  platformRevenuePaise: number;
  gstPaise: number;
  days?: number;
  dailyRatePaise?: number;
  isFree: boolean;
  summary: string;
}

export const CUSTOMER_FEE_BPS = 500; // 5.00%
export const PROVIDER_FEE_BPS = 500; // 5.00%
export const ADS_DAILY_RATE_PAISE = 10000; // ₹100/day
export const ADS_GST_BPS = 1800; // 18% GST disclosed transparently

export function inrToPaise(inrAmount: number): number {
  if (!Number.isFinite(inrAmount) || inrAmount < 0) return 0;
  return Math.round(inrAmount * 100);
}

export function formatInrFromPaise(paise: number): string {
  const safe = Math.max(0, Math.round(paise));
  const rupees = safe / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: safe % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Authoritative OUTS11 Commission & Pricing Engine (integer paise).
 * - Paid Tasks, Learn, Paid Partner: 5% customer fee + 5% provider fee from base amount.
 *   Example: base ₹1,000 (100000 paise) -> customer fee ₹50, provider fee ₹50,
 *   customer total ₹1,050, provider payout ₹950, gross platform revenue ₹100.
 * - Free Partner: ₹0 fees.
 * - OUTS11 Ads: ₹100/day base + 18% GST disclosed before payment (no two-sided commission).
 */
export function calculateCommissionQuote(params: {
  module: PricingModule;
  baseAmountPaise?: number;
  days?: number;
}): CommissionQuote {
  const { module } = params;

  if (module === 'Ads') {
    const days = Math.min(60, Math.max(1, Math.round(params.days || 1)));
    const baseAmountPaise = days * ADS_DAILY_RATE_PAISE;
    const gstPaise = Math.round((baseAmountPaise * ADS_GST_BPS) / 10000);
    const totalPaise = baseAmountPaise + gstPaise;
    return {
      module,
      baseAmountPaise,
      customerFeePaise: 0,
      providerFeePaise: 0,
      customerTotalPaise: totalPaise,
      providerPayoutPaise: 0,
      platformRevenuePaise: baseAmountPaise,
      gstPaise,
      days,
      dailyRatePaise: ADS_DAILY_RATE_PAISE,
      isFree: false,
      summary: `${days} day${days === 1 ? '' : 's'} × ₹100/day (${formatInrFromPaise(baseAmountPaise)} base + ${formatInrFromPaise(gstPaise)} GST = ${formatInrFromPaise(totalPaise)} total)`,
    };
  }

  const baseAmountPaise = Math.max(0, Math.round(params.baseAmountPaise || 0));

  if ((module === 'Partner' || module === 'Learn') && baseAmountPaise === 0) {
    return {
      module,
      baseAmountPaise: 0,
      customerFeePaise: 0,
      providerFeePaise: 0,
      customerTotalPaise: 0,
      providerPayoutPaise: 0,
      platformRevenuePaise: 0,
      gstPaise: 0,
      isFree: true,
      summary: 'Free collaboration or lesson (₹0 platform fee)',
    };
  }

  const customerFeePaise = Math.round((baseAmountPaise * CUSTOMER_FEE_BPS) / 10000);
  const providerFeePaise = Math.round((baseAmountPaise * PROVIDER_FEE_BPS) / 10000);
  const customerTotalPaise = baseAmountPaise + customerFeePaise;
  const providerPayoutPaise = Math.max(0, baseAmountPaise - providerFeePaise);
  const platformRevenuePaise = customerFeePaise + providerFeePaise;

  return {
    module,
    baseAmountPaise,
    customerFeePaise,
    providerFeePaise,
    customerTotalPaise,
    providerPayoutPaise,
    platformRevenuePaise,
    gstPaise: 0,
    isFree: baseAmountPaise === 0,
    summary: `Base ${formatInrFromPaise(baseAmountPaise)} • Customer pays ${formatInrFromPaise(customerTotalPaise)} (+5%) • Provider receives ${formatInrFromPaise(providerPayoutPaise)} (-5%)`,
  };
}

const PROHIBITED_CONTENT_PATTERNS: { pattern: RegExp; reason: string }[] = [
  {
    pattern: /\b(take my (?:online |final |college |semester )?exam|write my (?:online |final |college |semester )?exam|exam impersonation|proxy exam|cheat in exam|leak exam paper)\b/i,
    reason: 'Academic exam cheating and exam impersonation are prohibited on OUTS11.',
  },
  {
    pattern: /\b(do my homework|solve my graded quiz|write my thesis|plagiariz|ghostwrite assignment)\b/i,
    reason: 'Academic misconduct or submitting paid work as graded coursework is not allowed. Peer tutoring must teach concepts legitimately.',
  },
  {
    pattern: /\b(student loan|payday loan|lending money|credit card rent|otp rental|bank account rent)\b/i,
    reason: 'Peer lending, financial instrument sharing, and unregulated credit offers are prohibited.',
  },
  {
    pattern: /\b(weapon|firearm|knife|explosive|weed|marijuana|narcotic|prescription drug|alcohol delivery|vape|e-cigarette|counterfeit)\b/i,
    reason: 'Prohibited, age-restricted, or illegal items cannot be listed or advertised.',
  },
  {
    pattern: /\b(betting|gambling|casino|crypto pump|ponzi|escort|adult service)\b/i,
    reason: 'Illegal, deceptive, or prohibited commercial content is blocked under OUTS11 safety rules.',
  },
];

export function validateMarketplaceCompliance(text: string): {
  allowed: boolean;
  reason?: string;
} {
  const normalized = text.normalize('NFKC').trim();
  if (/\b(rent|rental|rentals|renting|for hire by the day|lease|leasing|sublet|hire out)\b|भाड्याने/i.test(normalized)) {
    return { allowed: false, reason: 'Only campus services and collaborations are supported.' };
  }
  for (const rule of PROHIBITED_CONTENT_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}

export type CancellationScenario =
  | 'customer_unilateral_post_acceptance'
  | 'pre_selection'
  | 'provider_initiated'
  | 'mutual_agreement'
  | 'provider_non_performance'
  | 'safety_concern'
  | 'fraud_suspected'
  | 'technical_failure'
  | 'dispute_resolution';

export interface SimulatedCancellationQuote {
  isTestOnly: true;
  scenario: CancellationScenario;
  exemptFromFee: boolean;
  exemptionReason: string;
  baseAmountPaise: number;
  paidAmountPaise: number;
  simulatedFeePaise: number;
  simulatedRefundPaise: number;
  feeRatePercent: number;
  feeCapPaise: number;
  realActiveFeePaise: 0;
  realActiveRefundPaise: number;
  explanation: string;
}

export const SIMULATED_CANCELLATION_FEE_BPS = 200; // 2.00%
export const SIMULATED_CANCELLATION_CAP_PAISE = 3000; // ₹30 cap

/**
 * TEST-ONLY Cancellation Fee Simulator (Rule: 2% of base amount capped at ₹30).
 * Real cancellation fees remain disabled (₹0) across all flows until explicitly activated.
 */
export function simulateTestCancellationFee(params: {
  baseAmountPaise: number;
  paidAmountPaise: number;
  scenario: CancellationScenario;
}): SimulatedCancellationQuote {
  const base = Math.max(0, Math.round(params.baseAmountPaise || 0));
  const paid = Math.max(0, Math.round(params.paidAmountPaise || 0));

  const exemptionReasons: Record<CancellationScenario, string> = {
    customer_unilateral_post_acceptance: 'Unilateral customer cancellation after performer acceptance (subject to simulated 2% fee, capped at ₹30).',
    pre_selection: 'Cancelled before performer selection — full refund (₹0 fee).',
    provider_initiated: 'Provider-initiated cancellation — exempt (₹0 fee).',
    mutual_agreement: 'Mutual cancellation agreed by both students — exempt (₹0 fee).',
    provider_non_performance: 'Provider non-performance / no-show — exempt (₹0 fee).',
    safety_concern: 'Safety concern reported — exempt (₹0 fee).',
    fraud_suspected: 'Suspected fraud or policy violation — exempt (₹0 fee).',
    technical_failure: 'Payment/platform technical failure — exempt (₹0 fee).',
    dispute_resolution: 'Genuine dispute under OUTS11 review — exempt (₹0 fee).',
  };

  const exempt = params.scenario !== 'customer_unilateral_post_acceptance' || base === 0 || paid === 0;
  const rawSimulated = exempt
    ? 0
    : Math.min(
        SIMULATED_CANCELLATION_CAP_PAISE,
        Math.round((base * SIMULATED_CANCELLATION_FEE_BPS) / 10000)
      );
  const simulatedFeePaise = Math.min(paid, rawSimulated);
  const simulatedRefundPaise = Math.max(0, paid - simulatedFeePaise);

  return {
    isTestOnly: true,
    scenario: params.scenario,
    exemptFromFee: exempt,
    exemptionReason: exemptionReasons[params.scenario],
    baseAmountPaise: base,
    paidAmountPaise: paid,
    simulatedFeePaise,
    simulatedRefundPaise,
    feeRatePercent: 2,
    feeCapPaise: SIMULATED_CANCELLATION_CAP_PAISE,
    realActiveFeePaise: 0,
    realActiveRefundPaise: paid,
    explanation: exempt
      ? `Simulated refund: ${formatInrFromPaise(paid)} (₹0 simulated fee — ${exemptionReasons[params.scenario]})`
      : `TEST-ONLY simulation: Base ${formatInrFromPaise(base)}, paid ${formatInrFromPaise(paid)}, 2% fee capped at ₹30 = ${formatInrFromPaise(simulatedFeePaise)}, simulated refund = ${formatInrFromPaise(simulatedRefundPaise)}. Real policy currently charges ₹0.`,
  };
}

/**
 * Estimates gateway processing + tax overhead separately from gross commission
 * so Admin Console never claims gross commission equals net profit.
 */
export function estimateGatewayChargePaise(grossCustomerVolumePaise: number): number {
  const vol = Math.max(0, Math.round(grossCustomerVolumePaise || 0));
  // Estimated ~2% blended UPI/Card gateway charge (+18% GST on gateway fee ≈ 2.36%)
  return Math.round((vol * 236) / 10000);
}

