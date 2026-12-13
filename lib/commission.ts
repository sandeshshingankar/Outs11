export type PricingModule = 'Tasks' | 'Learn' | 'Rent' | 'Partner' | 'Ads';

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
 * - Paid Tasks, Learn, Rent, Paid Partner: 5% customer fee + 5% provider fee from base amount.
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

  if (module === 'Partner' && baseAmountPaise === 0) {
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
      summary: 'Free Campus Partner Meetup (₹0 platform fee)',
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
    pattern: /\b(take my exam|write my exam|exam impersonation|proxy exam|cheat in exam|leak exam paper)\b/i,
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
  const normalized = text.trim();
  for (const rule of PROHIBITED_CONTENT_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      return { allowed: false, reason: rule.reason };
    }
  }
  return { allowed: true };
}
