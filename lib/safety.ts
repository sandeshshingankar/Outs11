export type OffPlatformCategory =
  | 'upi_handle'
  | 'whatsapp_payment'
  | 'external_link'
  | 'cancel_bypass';

export interface OffPlatformDetectionResult {
  flagged: boolean;
  category: OffPlatformCategory | null;
  summary: string;
}

const UPI_HANDLE_PATTERN =
  /\b[a-zA-Z0-9._-]{2,}@(okaxis|okicici|oksbi|okhdfcbank|ybl|ibl|axl|paytm|ptyes|ptaxis|upi|icici|sbi|hdfcbank|kotak|apl|abfspay)\b/i;

const UPI_URI_PATTERN = /\bupi:\/\/pay\b/i;

const WHATSAPP_PAYMENT_PATTERN =
  /\b(whatsapp|wa\.me|dm on insta|telegram|pay on gpay|pay via phonepe number|send to my number|gpay me|phonepe me|paytm kar)\b/i;

const EXTERNAL_PAYMENT_LINK_PATTERN =
  /\b(razorpay\.me|paytm\.me|cashfree\.com\/|instamojo\.com\/|paypal\.me)\b/i;

const CANCEL_BYPASS_PATTERN =
  /\b(cancel (the )?(order|task|booking) and pay|pay (me )?directly|bypass (outs11|platform|fee)|save (the )?5% fee|outside outs11)\b/i;

export const OFF_PLATFORM_WARNING_COPY =
  'Keep your transaction on OUTS11 for payment records, support and dispute assistance.';

/**
 * Advisory off-platform payment cue detector for 1:1 chat messages and drafts.
 * Displays warnings and reporting shortcuts without ever auto-banning students.
 */
export function detectOffPlatformPaymentSignal(text: string): OffPlatformDetectionResult {
  const input = String(text || '').trim();
  if (!input) {
    return { flagged: false, category: null, summary: '' };
  }

  if (CANCEL_BYPASS_PATTERN.test(input)) {
    return {
      flagged: true,
      category: 'cancel_bypass',
      summary: `${OFF_PLATFORM_WARNING_COPY} Bypassing platform checkout removes refund & dispute records.`,
    };
  }

  if (UPI_URI_PATTERN.test(input) || UPI_HANDLE_PATTERN.test(input)) {
    return {
      flagged: true,
      category: 'upi_handle',
      summary: `${OFF_PLATFORM_WARNING_COPY} Direct UPI handles are outside protected platform checkout.`,
    };
  }

  if (EXTERNAL_PAYMENT_LINK_PATTERN.test(input)) {
    return {
      flagged: true,
      category: 'external_link',
      summary: `${OFF_PLATFORM_WARNING_COPY} Avoid external payment links shared inside chat.`,
    };
  }

  if (WHATSAPP_PAYMENT_PATTERN.test(input)) {
    return {
      flagged: true,
      category: 'whatsapp_payment',
      summary: `${OFF_PLATFORM_WARNING_COPY} Avoid moving payments to WhatsApp or external chat apps.`,
    };
  }

  return { flagged: false, category: null, summary: '' };
}

const memoryBuckets = new Map<string, number[]>();

/**
 * Lightweight client/server sliding-window anti-spam cooldown helper.
 * Tracks timestamps safely per action key without interfering with normal usage.
 */
export function checkActionRateLimit(
  key: string,
  windowMs: number,
  maxActions: number
): { allowed: boolean; waitSeconds: number; countInWindow: number } {
  const now = Date.now();
  const storageKey = `outs11_rl_${key}`;
  let timestamps: number[] = [];

  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          timestamps = parsed.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
        }
      }
    } catch {
      timestamps = memoryBuckets.get(key) || [];
    }
  } else {
    timestamps = memoryBuckets.get(key) || [];
  }

  const active = timestamps.filter((ts) => now - ts < windowMs);
  if (active.length >= maxActions) {
    const oldest = active[0] || now;
    const waitMs = Math.max(1000, windowMs - (now - oldest));
    return {
      allowed: false,
      waitSeconds: Math.ceil(waitMs / 1000),
      countInWindow: active.length,
    };
  }

  const next = [...active, now].slice(-Math.max(1, maxActions * 2));
  memoryBuckets.set(key, next);
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
  }

  return {
    allowed: true,
    waitSeconds: 0,
    countInWindow: next.length,
  };
}
