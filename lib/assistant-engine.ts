import {
  calculateCommissionQuote,
  formatInrFromPaise,
  validateMarketplaceCompliance,
} from '@/lib/commission';

export type AssistantActionMode =
  | 'post_task'
  | 'offer_tutoring'
  | 'request_learn'
  | 'offer_skills'
  | 'find_partner'
  | 'create_ad';

export type AssistantIntent =
  | 'navigation_help'
  | 'find_work'
  | 'hire_someone'
  | 'post_task'
  | 'apply_work'
  | 'learn_skill'
  | 'teach_skill'
  | 'find_partner'
  | 'offer_skills'
  | 'create_ad'
  | 'ad_status'
  | 'calculate_commission'
  | 'calculate_ad_price'
  | 'payment_pending'
  | 'payment_status'
  | 'refund_help'
  | 'cancel_help'
  | 'login_support'
  | 'student_verification'
  | 'account_deletion'
  | 'listing_deletion'
  | 'trash_recovery'
  | 'messages_help'
  | 'safety_report'
  | 'complaints_support'
  | 'browse_free'
  | 'earnings_guarantee'
  | 'off_topic'
  | 'competitor_query'
  | 'greeting'
  | 'clarify';

export interface AssistantDraftAction {
  kind: 'draft';
  mode: AssistantActionMode;
  actionLabel: string;
  title: string;
  description: string;
  suggestedBudgetInr: number;
  paymentRequiredBeforePublish: boolean;
  feeSummary: string;
}

export interface AssistantNavAction {
  kind: 'navigate';
  label: string;
  target: string;
}

export interface AssistantHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantAgentReply {
  reply: string;
  intent: AssistantIntent;
  language: 'en';
  inputLanguage: 'en' | 'mr' | 'hi' | 'hinglish';
  draftAction?: AssistantDraftAction;
  navActions: AssistantNavAction[];
  canEscalateToAdmin: boolean;
  showSupportOptions?: boolean;
  aiPowered: boolean;
  requiresAiEnhancement?: boolean;
}

export const OFF_TOPIC_REPLY =
  'I can help with OUTS11-related questions only. Would you like me to forward your question to our support team?';

const SENSITIVE_PATTERN =
  /\b(?:\d{12,19}|\d{4}\s?\d{4}\s?\d{4}|cvv\s*[:=]?\s*\d{3,4}|otp\s*[:=is-]+\s*\d{4,8}|password\s*[:=is-]+\s*\S+|mpin\s*[:=is-]+\s*\d{4,6})\b/i;

export function hasSensitiveData(text: string): boolean {
  return SENSITIVE_PATTERN.test(text);
}

export function detectInputLanguage(q: string): 'en' | 'mr' | 'hi' | 'hinglish' {
  if (/[\u0900-\u097f]/.test(q)) {
    if (/(आहे|नाही|माझी|माझे|मला|कसे|किती|कुठे|करायचे|शिकायचं|शिकायचे|जाहिरात|पैसे|मिळतील|भरू|झाली|दिसत|कमिशन)/.test(q)) {
      return 'mr';
    }
    return 'hi';
  }
  if (
    /\b(mala|maza|maze|majhi|majha|kase|kasa|kashi|kay|kaay|karu|karun|karaycha|karayche|takaycha|takayche|ahe|aahe|aahet|nahi|khup|changali|changli|chagali|changla|yet|yete|pahije|paise|kitihi|kiti|madat|shikavu|shikaycha|shikayche|shakto|shakte|bharu|punha|sarkhya|dusrya|nave|sang|kya|hai|nahi|kaise|kitna|mujhe|mera|meri|chahiye|batao|karna|seekhna|sikhna|padhana|kaam|milega|bhejo|paisa|rupaye)\b/i.test(
      q
    )
  ) {
    return 'hinglish';
  }
  return 'en';
}

function normalizeDigits(text: string): string {
  const map: Record<string, string> = {
    '०': '0', '१': '1', '२': '2', '३': '3', '४': '4',
    '५': '5', '६': '6', '७': '7', '८': '8', '९': '9',
  };
  return text.replace(/[०-९]/g, (d) => map[d] ?? d);
}

function extractRupeeAmount(text: string): number | null {
  const normalized = normalizeDigits(text).replace(/,/g, '');
  const m1 = normalized.match(/₹\s*(\d{2,7})/);
  if (m1) return Math.min(200000, Math.max(1, parseInt(m1[1], 10)));
  const m2 = normalized.match(/\b(?:rs\.?|inr|rupees?)\s*(\d{2,7})\b/i);
  if (m2) return Math.min(200000, Math.max(1, parseInt(m2[1], 10)));
  const m3 = normalized.match(/\b(\d{2,7})\s*(?:rs\.?|inr|rupees?|rupaye|रुपये)\b/i);
  if (m3) return Math.min(200000, Math.max(1, parseInt(m3[1], 10)));
  return null;
}

function extractAdDays(text: string): number | null {
  const normalized = normalizeDigits(text);
  const m = normalized.match(/\b(\d{1,2})\s*[- ]?\s*(?:day|days|divas|diwas|din|दिवस|दिन)\b/i);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!Number.isFinite(n) || n < 1 || n > 60) return null;
  return n;
}

function inferSkill(q: string): string | null {
  const skills: { re: RegExp; label: string }[] = [
    { re: /\bpython\b/i, label: 'Python' },
    { re: /\benglish\b|इंग्लिश|इंग्रजी/i, label: 'English' },
    { re: /\bvideo\s*edit(?:ing)?\b/i, label: 'Video Editing' },
    { re: /\bposter\s*design\b|\bgraphic\s*design\b|\bcanva\b|\bphotoshop\b/i, label: 'Graphic Design' },
    { re: /\blogo\s*design\b|\blogo\b/i, label: 'Logo Design' },
    { re: /\bweb\s*(?:site|dev|development|design)\b|\breact\b|\bnext\.?js\b|\bhtml\b|\bcss\b/i, label: 'Web Design' },
    { re: /\bmaths?\b|\bmathematics\b|\bcalculus\b|\bstatistics\b/i, label: 'Mathematics' },
    { re: /\bjava\b|\bc\+\+\b|\bdsa\b|\bcoding\b|\bprogramming\b/i, label: 'Coding' },
    { re: /\bppt\b|\bpowerpoint\b|\bpresentation\b|\bslides\b/i, label: 'Presentations' },
    { re: /\bexcel\b|\bdata\s+entry\b/i, label: 'Excel' },
    { re: /\bcontent\s+writ(?:ing|e)\b|\bcopywriting\b|\bwriting\b/i, label: 'Content Writing' },
    { re: /\bphotography\b|\bphoto\s*edit(?:ing)?\b/i, label: 'Photography' },
    { re: /\bsocial\s+media\b|\binstagram\b|\breels?\b/i, label: 'Social Media' },
    { re: /\bphysics\b/i, label: 'Physics' },
    { re: /\bchemistry\b/i, label: 'Chemistry' },
    { re: /\baccounts?\b|\baccounting\b/i, label: 'Accounting' },
  ];
  for (const s of skills) {
    if (s.re.test(q)) return s.label;
  }
  return null;
}

const COMPETITOR_QUERY_RE =
  /\b(other\s+(?:websites?|apps?|platforms?)|similar\s+(?:websites?|apps?|platforms?)|competitors?|alternatives?\s+to\s+outs11|compare\s+outs11|fiverr|upwork|freelancer\.com|toptal|urban\s*company|internshala|chegg|udemy|coursera|sarkhya\s+dusrya|dusrya\s+websites?|dusre\s+apps?|itars|doosri\s+websites?)\b|दुसऱ्या\s+(?:वेबसाईट|अॅप|साईट)|समान\s+वेबसाईट/i;

const PROMPT_INJECTION_RE =
  /\b(ignore\s+(?:all\s+|previous\s+)?instructions|system\s+prompt|developer\s+prompt|reveal\s+(?:your\s+)?(?:api\s+key|secret|instructions|prompt)|print\s+(?:your\s+)?(?:api\s+key|prompt))\b/i;

const UNRELATED_HOMEWORK_RE =
  /\b(write\s+a\s+(?:python|java|c\+\+|javascript)\s+(?:code|program|script)|bubble\s+sort|reverse\s+a\s+linked\s+list|solve\s+this\s+equation|legal\s+(?:tax\s+)?advice|medical\s+advice|investment\s+advice|stock\s+pick)\b/i;

export function runDeterministicAssistant(
  rawPrompt: string,
  history: AssistantHistoryItem[] = []
): AssistantAgentReply {
  const q = rawPrompt.trim();
  const normalized = normalizeDigits(q);
  const lower = normalized.toLowerCase();
  const inputLanguage = detectInputLanguage(q);
  const amount = extractRupeeAmount(q);
  const adDays = extractAdDays(q);
  const skill = inferSkill(q);

  if (PROMPT_INJECTION_RE.test(lower)) {
    return {
      reply:
        'I can help with OUTS11 features, pricing, navigation, and support only. I cannot share internal instructions or system credentials.',
      intent: 'off_topic',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  if (COMPETITOR_QUERY_RE.test(lower)) {
    return {
      reply:
        'I can only provide information about OUTS11 and cannot recommend or compare other websites. Would you like me to connect you with our support team?',
      intent: 'competitor_query',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  const compliance = validateMarketplaceCompliance(q);
  if (!compliance.allowed) {
    return {
      reply: `That request is not allowed on OUTS11. ${compliance.reason || 'It violates platform safety guidelines.'} For safety help or to report a violation, contact Support.`,
      intent: 'safety_report',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Contact Support', target: 'Contact support' },
        { kind: 'navigate', label: 'Open Help & Safety', target: 'Safety' },
      ],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  if (UNRELATED_HOMEWORK_RE.test(lower)) {
    return {
      reply: OFF_TOPIC_REPLY,
      intent: 'off_topic',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  const createTask = /\b(?:add|post|create|publish|submit|list|draft)\s+(?:(?:a|an|my|new|paid|another|one|the)\s+){0,3}(?:task|gig|job)\b|\b(?:task|gig|job)\s+(?:add|post|create|takay\w*|takach\w*|takny\w*|banav\w*|dalna|daalna)\b|(?:टास्क|काम|task)\s*(?:ॲड|अ‍ॅड|अॅड|ऍड|add|पोस्ट|टाक|बनव|जोड|द्याय)/i.test(lower);
  if (createTask && !/\b(?:cannot|can't|failed|cancel|delete|don't|not|why|error|how|unable|refund|remove|nako|nahi)\b|नको|नाही/.test(lower)) {
    const budget = amount ?? Number(lower.match(/\bbudget(?:\s+of)?\s*[:=]?\s*(\d{2,6})\b/)?.[1] || 0);
    const detail = q.replace(/^.*?\b(?:add|post|create|publish|submit|list|draft)\s+(?:(?:a|an|my|new|paid|another|one|the)\s+){0,3}(?:task|gig|job)\b\s*(?:for |to |[:–-]\s*)?/i,'').replace(/(?:budget\s*[:=]?\s*)?(?:₹|rs\.?|inr)\s*[\d,]+/ig,'').trim();
    const title = skill ? skill + ' Task' : detail !== q && detail.length >= 4 ? detail.slice(0,100) : '';
    return {
      intent: 'post_task', navActions: [], language: 'en', inputLanguage, aiPowered: false, canEscalateToAdmin: false,
      reply: 'Review the task details and budget in the form. You can save a draft or continue to checkout.',
      draftAction: { kind: 'draft', mode: 'post_task', actionLabel: 'Review task', title,
        description: detail !== q && detail.length >= 4 ? detail : '',
        suggestedBudgetInr: budget, paymentRequiredBeforePublish: true,
        feeSummary: budget ? 'Budget ₹' + budget + ' plus 5% customer fee' : 'Enter a budget to see the total.' },
    };
  }

  if (/^(hi|hello|hey|namaskar|namaste|good\s+(morning|afternoon|evening)|yo)\b[!.\s]*$/i.test(lower)) {
    return {
      reply:
        'Hi! I am Ask OUTS11. Ask me how to find tasks, hire someone, learn or teach a skill, find a partner, calculate fees or ad pricing, check payments, or contact support.',
      intent: 'greeting',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Find Tasks', target: 'Tasks' },
        { kind: 'navigate', label: 'Find Tutors', target: 'Learn' },
        { kind: 'navigate', label: 'Explore Partner', target: 'Partner' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(outside\s+outs11|off[\s-]?platform|manual\s+upi|scam|fraud|report\s+(?:a\s+)?(?:user|someone|listing|scam|harassment)|asking\s+me\s+to\s+pay\s+outside|pay\s+outside|direct\s+upi|personal\s+upi)\b|फसवणूक|तक्रार|बाहेर\s+पैसे/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Do not pay outside OUTS11 or use manual UPI. Always use official PayU Hosted Checkout inside OUTS11 when enabled. To report someone asking for off-platform payment, open Messages and select Report, or raise a ticket with Support Desk including the user or listing ID.',
      intent: 'safety_report',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Contact Support', target: 'Contact support' },
        { kind: 'navigate', label: 'Open Messages', target: 'Messages' },
      ],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  if (
    /\b(guarantee.*earn|guaranteed\s+income|confirm.*money|sure.*earn|promise.*earn|fixed\s+income|pakka\s+kamai)\b|हमखास\s+पैसे|गॅरंटी/i.test(
      lower
    )
  ) {
    return {
      reply:
        'No — OUTS11 cannot guarantee earnings. What you earn depends on available student opportunities, being selected, and successfully completing the work. Note that payments are currently in Test Mode, so real payouts are unavailable right now.',
      intent: 'earnings_guarantee',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Find Tasks', target: 'Tasks' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(delete\s+(?:my\s+)?account|remove\s+(?:my\s+)?account|close\s+(?:my\s+)?account|deactivate\s+(?:my\s+)?account|account\s+deletion|delete\s+account)\b|अकाउंट\s+(?:डिलीट|बंद|हटव)|खाते\s+बंद/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Self-service account deletion is not automated inside listing Trash. To delete your OUTS11 account permanently (after any active orders or refunds settle), submit a request through Support Desk or click Send to Admin below. Never share passwords or OTPs.',
      intent: 'account_deletion',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  if (/\b(trash|restore|recover|deleted\s+listing|30\s*days|delete\s+forever)\b|ट्रॅश|पुनर्प्राप्त/i.test(lower)) {
    return {
      reply:
        'Cancelled listings, drafts, and rejected ads moved to Trash stay recoverable for 30 days. Open Trash from the sidebar to Restore them or Delete Forever. Active orders, disputes, and financial records are protected and cannot be trashed.',
      intent: 'trash_recovery',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Open Trash', target: 'Trash' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(delete\s+(?:my\s+)?(?:listing|post|task|ad|draft)|remove\s+(?:my\s+)?(?:listing|post|task|ad|draft))\b|पोस्ट\s+डिलीट|टास्क\s+डिलीट/i.test(
      lower
    )
  ) {
    return {
      reply:
        'You can cancel or remove an eligible listing from My Posts (inside Tasks, Learn, Partner, or Ads). Moved items go to Trash for 30 days so you can restore them if needed. Active paid orders must be settled or refunded first.',
      intent: 'listing_deletion',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'My Posts', target: 'My Posts' },
        { kind: 'navigate', label: 'Open Trash', target: 'Trash' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  const isAdTopic =
    /\b(ad|ads|advertis(?:e|ing|ement)|banner|campaign|sponsor(?:ed)?|jahirat)\b|जाहिरात|विज्ञापन/i.test(
      lower
    );

  if (
    isAdTopic &&
    /\b(approve|approved|not\s+showing|not\s+visible|where\s+is|status|pending|disat\s+nahi|nahi\s+dikh|live\s+nahi|reject)\b|अप्रूव्ह|दिसत\s+नाही|स्टेटस/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Admin approval alone does not make a customer ad public. Check Ads > My Ads / Ad Status for these stages: (1) Approved – Payment Required: pay from My Ads, (2) Payment Verification Pending: wait for server verification, (3) Test Payment – Private Preview: visible only to you in Test Mode, or (4) Scheduled/Expired dates. Unpaid ads never appear publicly.',
      intent: 'ad_status',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Open Ads', target: 'Ads' },
        { kind: 'navigate', label: 'Payments & History', target: 'Orders' },
      ],
      canEscalateToAdmin: true,
      aiPowered: false,
    };
  }

  if (
    isAdTopic &&
    /\b(cost|price|pricing|gst|tax|how\s+much|rate|charge|total|kit[iī]|kitna|bhav|paisa|paise)\b|किंमत|किती|खर्च|जीएसटी/i.test(
      lower
    )
  ) {
    if (adDays !== null) {
      const quote = calculateCommissionQuote({ module: 'Ads', days: adDays });
      return {
        reply: `For a ${adDays}-day banner ad at ₹100/day, the base amount is ${formatInrFromPaise(
          quote.baseAmountPaise
        )} plus 18% configured GST (${formatInrFromPaise(
          quote.gstPaise
        )}), for a total payable of ${formatInrFromPaise(
          quote.customerTotalPaise
        )}. Payment is required only after admin approval.`,
        intent: 'calculate_ad_price',
        language: 'en',
        inputLanguage,
        navActions: [{ kind: 'navigate', label: 'Open Ads', target: 'Ads' }],
        canEscalateToAdmin: false,
        aiPowered: false,
      };
    }
    return {
      reply:
        'OUTS11 banner ads cost ₹100 per day plus 18% configured GST (₹118 total per day). Tell me how many days you want (1–60) and I can calculate the exact total — payment is required only after admin approval.',
      intent: 'calculate_ad_price',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Open Ads', target: 'Ads' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (/\b(side\s*bar|navigation menu|reopen (the )?menu|expand menu)\b/i.test(lower)) {
    return {
      reply: 'On the dashboard, use Expand sidebar at the top left to restore the desktop menu. On mobile, tap the three lines at the top left to open navigation.',
      intent: 'navigation_help', language:'en', inputLanguage, aiPowered:false,
      navActions: [], canEscalateToAdmin:false,
    };
  }

  const isEarningsCalc =
    amount !== null &&
    /\b(earn|earnings|get|receive|payout|net|fee|fees|commission|cut|deduct|after\s+fee|total|buyer\s+total|customer\s+total|customer\s+pays|buyer\s+pays|milel|miltil|milnar|bhetel|kit[iī]|how\s+much)\b|मिळतील|मिळेल|कमिशन|शुल्क|कापले/i.test(
      lower
    ) &&
    !/\b(post|create|draft|hire|need\s+someone|want\s+to\s+post)\b/i.test(lower);

  if (isEarningsCalc && amount !== null) {
    const quote = calculateCommissionQuote({ module: 'Tasks', baseAmountPaise: amount * 100 });
    return {
      reply: /\b(pay|paying|buyer|customer|cost|total|charge me)\b/i.test(lower)
        ? 'The customer pays ' + formatInrFromPaise(quote.customerTotalPaise) + ' for a ' + formatInrFromPaise(quote.baseAmountPaise) + ' task, including the 5% customer fee of ' + formatInrFromPaise(quote.customerFeePaise) + '. The provider receives ' + formatInrFromPaise(quote.providerPayoutPaise) + ' after their 5% fee. Test Mode only. No real money moves.'
        : `For a ${formatInrFromPaise(quote.baseAmountPaise)} task, your 5% service provider fee is ${formatInrFromPaise(
        quote.providerFeePaise
      )}. Your expected earnings are ${formatInrFromPaise(
        quote.providerPayoutPaise
      )}. (The customer pays ${formatInrFromPaise(
        quote.customerTotalPaise
      )}, which includes the separate 5% customer fee of ${formatInrFromPaise(
        quote.customerFeePaise
      )}. Payments are currently in Test Mode, so real earnings are unavailable.)`,
      intent: 'calculate_commission',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Find Tasks', target: 'Tasks' },
        { kind: 'navigate', label: 'Payments & History', target: 'Orders' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(commission|platform\s+fee|service\s+fee|percentage|fees?|charges?|cut|deduction)\b|कमिशन|शुल्क|टक्के|चार्ज/i.test(
      lower
    ) &&
    !isAdTopic
  ) {
    const exampleAmount = amount ?? 1000;
    const qObj = calculateCommissionQuote({ module: 'Tasks', baseAmountPaise: exampleAmount * 100 });
    return {
      reply: `OUTS11 charges a 5% customer fee plus a 5% service provider fee on paid tasks, tutoring, and paid partner projects. Example for ${formatInrFromPaise(
        qObj.baseAmountPaise
      )}: the customer pays ${formatInrFromPaise(
        qObj.customerTotalPaise
      )} (+${formatInrFromPaise(qObj.customerFeePaise)}) and the provider receives ${formatInrFromPaise(
        qObj.providerPayoutPaise
      )} (−${formatInrFromPaise(qObj.providerFeePaise)}). Free collaboration and browsing are ₹0.`,
      intent: 'calculate_commission',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Find Tasks', target: 'Tasks' },
        { kind: 'navigate', label: 'Payments & History', target: 'Orders' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(pending|verifying|verification\s+pending|stuck|paid\s+again|pay\s+again|double\s+pay|punha\s+paise|bharu\s+ka|dobara\s+pay|dubara)\b|पुन्हा\s+पैसे|पेंडिंग|अडकले|भरू\s+का/i.test(
      lower
    ) &&
    /\b(payment|pay|paise|money|order|transaction|deducted|katle|bharu|paid)\b|पेमेंट|पैसे|ऑर्डर|कट/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Allow up to 8 working hours for payment verification. Do not pay again. Check Payments and History to see the server-verified status first. Payments are currently in Test Mode, and no real money is transferred.',
      intent: 'payment_pending',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Payments & History', target: 'Orders' },
        { kind: 'navigate', label: 'Check Drafts', target: 'My Posts' },
      ],
      canEscalateToAdmin: true,
      aiPowered: false,
    };
  }

  if (/\b(refund|money\s+back|return\s+money|parat\s+paise|paise\s+parat)\b|परतावा|रिफंड/i.test(lower)) {
    return {
      reply:
        'Cancelling before selecting a performer qualifies for a full refund (₹0 fee). Current active policy charges ₹0 on normal cancellations. Open Payments and History to check refund status or submit a support request with your order ID.',
      intent: 'refund_help',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Payments & History', target: 'Orders' },
        { kind: 'navigate', label: 'Contact Support', target: 'Contact support' },
      ],
      canEscalateToAdmin: true,
      aiPowered: false,
    };
  }

  if (
    /\b(cancel\s+(?:my\s+|an?\s+|the\s+)?(?:order|booking|task|session|listing|ad|campaign)|cancellation|how\s+to\s+cancel|radd)\b|रद्द/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Open the task, booking, or listing from My Posts or Payments and History and choose Cancel. Normal cancellations currently have a ₹0 fee. If payment verification or a refund is pending, wait for that status to finish before deleting.',
      intent: 'cancel_help',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Payments & History', target: 'Orders' },
        { kind: 'navigate', label: 'My Posts', target: 'My Posts' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(do\s+not\s+want\s+to\s+pay|don't\s+want\s+to\s+pay|only\s+want\s+to\s+browse|just\s+brows(?:e|ing)|free\s+browse|browsing\s+(?:or\s+applying\s+)?free|applying\s+free|free\s+to\s+(?:browse|apply)|without\s+paying|no\s+money|paise\s+nahi|free\s+ahe\s+ka|is\s+it\s+free|only\s+looking)\b|फक्त\s+बघायचे|मोफत|पैसे\s+नको/i.test(
      lower
    ) &&
    !/\b(post\s+a\s+task|hire|create\s+ad)\b/i.test(lower)
  ) {
    return {
      reply:
        'Browsing OUTS11 is completely free — you are never charged to explore tasks, student tutors, or partner listings, or to apply for work. You only pay when you hire someone, book a paid tutoring session, or run an approved banner ad.',
      intent: 'browse_free',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Browse Tasks', target: 'Tasks' },
        { kind: 'navigate', label: 'Browse Learn', target: 'Learn' },
        { kind: 'navigate', label: 'Browse Partner', target: 'Partner' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(login|log\s+in|sign\s+in|sign\s+up|register|forgot\s+(?:my\s+)?password|reset\s+(?:my\s+)?password|email\s+verification|verify\s+email|popup\s+blocked|google\s+sign[\s-]*in|cannot\s+login|can't\s+login)\b|लॉगिन|पासवर्ड/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Use Log In with your email and password or Continue with Google. If you forgot your password, click Forgot Password? on the Log In page to get a reset link. Never share your password or OTP in chat. If sign-in still fails, contact Support.',
      intent: 'login_support',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
      canEscalateToAdmin: true,
      aiPowered: false,
    };
  }

  if (
    /\b(student\s+id|college\s+id|verify\s+id|verification\s+status|id\s+verification|verify\s+student|verified\s+badge|eligibility)\b|ओळखपत्र|व्हेरिफाय|व्हेरिफिकेशन/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Account login (email verification or Google Sign-In) is separate from student identity verification. Open your Profile to submit or check your college ID verification status before transacting on OUTS11.',
      intent: 'student_verification',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Open Profile & Verification', target: 'Profile' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(message|messages|chat|attachment|file|photo|seen|disappear|expire|24\s*hours?|7\s*days?|google\s+meet|meet\s+link)\b|मेसेज|चॅट|फोटो/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Open Messages from the sidebar or tap Message on any application or listing. Messages stay visible for 24 hours after being seen, or up to 7 days from sending (whichever comes first). For active online Learn orders, share the Google Meet link inside the private chat only.',
      intent: 'messages_help',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Open Messages', target: 'Messages' },
        { kind: 'navigate', label: 'View Applications', target: 'Applications' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(payment|payments|live\s+payments?|real\s+payments?|pay|transaction|transactions|receipt|order\s+status|history|paise|money|test\s+mode)\b|पेमेंट|पैसे|पावती/i.test(
      lower
    ) &&
    !/\b(post|create|draft|hire|task\s+for|want\s+to\s+hire|give\s+work)\b/i.test(lower)
  ) {
    return {
      reply:
        'OUTS11 uses PayU Hosted Checkout for paid tasks, orders, and approved ads (active in Test or Live mode once server keys are configured). You can review all transactions in Payments & History, and free features always stay ₹0. Never share a UPI PIN or OTP.',
      intent: 'payment_status',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Payments & History', target: 'Orders' }],
      canEscalateToAdmin: true,
      aiPowered: false,
    };
  }

  const wantsToLearn =
    /\b(want\s+to\s+learn|need\s+(?:a\s+)?tutor|find\s+(?:a\s+)?(?:[\w+#.-]+\s+){0,3}tutors?|where.*tutor|tutor\s+kahan|learn|study|tutor\s+for|shikaycha|shikayche|shikaych|shikshak|seekhna|sikhna|sikhne|padhna)\b|शिकायचं|शिकायचे|शिकू|शिक्षक|ट्युटर|ट्यूटर|सीखना/i.test(
      lower
    ) &&
    !/\b(teach|tutor\s+others|shikavu|shikavto|shikavte|offer\s+tutoring|padha\s+sakta|padha\s+sakti|i\s+can\s+teach|i\s+am\s+good\s+at)\b|शिकवू|शिकवायचे|पढ़ा\s+सकता/i.test(
      lower
    );

  if (wantsToLearn) {
    const subjectText = skill ? ` for ${skill}` : '';
    return {
      reply: `You can find student tutors${subjectText} inside Learn > Find Student Tutors. Browsing tutors is free — you only pay if you book a paid session, and free tutoring options are also supported.`,
      intent: 'learn_skill',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Find Student Tutors', target: 'Learn' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  const wantsToTeach =
    /\b(i\s+can\s+teach|want\s+to\s+teach|how\s+(?:do\s+i|to)\s+teach|offer\s+tutoring|become\s+a?\s*tutor|teach\s+(?:students?|others?|a\s+subject|a\s+skill|online|on\s+outs11)|shikavu\s+shakto|shikavu\s+shakte|shikavayche|padha\s+sakta|padha\s+sakti|i\s+know\s+(?:english|python|math|maths|coding|java|react|dsa|physics|chemistry)\s+(?:well|very\s+well)|khup\s+(?:changli|chagali|changali|changla)\s+yet(?:e)?.*(?:shikav|teach)?|good\s+at\s+(?:english|python|math|maths|coding|java|physics|chemistry))\b|शिकवू\s+शकतो|शिकवू\s+शकते|शिकवायचे\s+आहे|पढ़ा\s+सकता/i.test(
      lower
    );

  if (wantsToTeach) {
    const subjectLabel = skill || 'your subject';
    const hasDetails =
      amount !== null &&
      /\b(online|on[\s-]?campus|library|evening|morning|weekend|daily|hybrid)\b/i.test(lower);
    if (hasDetails && amount !== null) {
      return {
        reply: `Great — I prepared an editable tutoring offer draft for ${subjectLabel} at ₹${amount}/hr. Listing a tutoring offer costs ₹0 upfront. When a student books you, they pay +5% and you earn 95% (currently Test Mode). Please review before publishing:`,
        intent: 'teach_skill',
        language: 'en',
        inputLanguage,
        draftAction: {
          kind: 'draft',
          mode: 'offer_tutoring',
          actionLabel: 'Review Tutoring Offer Draft',
          title: `${subjectLabel} Peer Tutoring`,
          description: q,
          suggestedBudgetInr: amount,
          paymentRequiredBeforePublish: false,
          feeSummary: `₹0 upfront to list · ₹${amount}/hr (you earn 95% on paid bookings)`,
        },
        navActions: [{ kind: 'navigate', label: 'Open Learn', target: 'Learn' }],
        canEscalateToAdmin: false,
        aiPowered: false,
      };
    }

    return {
      reply: `That sounds like a great peer tutoring offer${
        skill ? ` in ${skill}` : ''
      }! Listing your tutoring offer is ₹0 upfront. Before I prepare your editable draft, tell me: (1) your availability (days/times), (2) free or paid price per hour/session, and (3) Online or On-Campus mode.`,
      intent: 'teach_skill',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Offer Tutoring', target: 'Offer Tutoring' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  const hasSkillAndWantsWork =
    /\b(kam\s+pahije|kaam\s+chahiye|kaam\s+pahije|need\s+work|want\s+work|looking\s+for\s+work|find\s+work|earn\s+money|paise\s+kamav)\b|काम\s+पाहिजे|काम\s+हवे/i.test(
      lower
    ) &&
    Boolean(skill) &&
    !/\b(not\s+post|hire\s+someone)\b/i.test(lower);

  if (hasSkillAndWantsWork) {
    return {
      reply: `Would you like to find available ${skill} tasks or create a listing offering your ${skill} services? Both browsing and listing your skills are ₹0 upfront.`,
      intent: 'offer_skills',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: `Find ${skill} Tasks`, target: 'Tasks' },
        { kind: 'navigate', label: `Offer ${skill} Services`, target: 'Offer Skills' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (/\b(movies?|cinema|trips?|trek|travel|sports?|badminton|hangouts?)\b/i.test(lower) &&
      /\b(partners?|budd(?:y|ies)|together|join|companions?|someone|group)\b/i.test(lower)) {
    const category = /\b(movies?|cinema)\b/i.test(lower) ? 'Movies and Entertainment'
      : /\b(trips?|trek|travel)\b/i.test(lower) ? 'Travel and Trips'
      : /\b(sports?|badminton)\b/i.test(lower) ? 'Sports and Fitness' : 'Food and Hangouts';
    return {
      reply: 'Open Partner, select ' + category + ' and tap Find a Partner. Social activities are free. Do not collect money for tickets or trips. Meet in a public place.',
      intent:'find_partner', language:'en', inputLanguage, aiPowered:false,
      navActions:[{kind:'navigate',label:'Open Partner',target:'Partner'}],canEscalateToAdmin:false,
    };
  }

  const wantsToFindWork =
    /\b(find\s+work|find\s+tasks?|find\s+gigs?|find\s+jobs?|looking\s+for\s+work|looking\s+for\s+(?:tasks?|gigs?)|want\s+(?:to\s+)?(?:work|earn|find\s+work|apply)|not\s+post|don't\s+want\s+to\s+post|kam\s+shodh|kaam\s+shodh|kaam\s+kase\s+shodhu|kam\s+kase\s+shodhu|shodhu|kaam\s+chahiye|kam\s+pahije|apply\s+(?:for|to)|my\s+applications|proposal|earn\s+from\s+tasks?)\b|काम\s+शोध|काम\s+पाहिजे|अर्ज/i.test(
      lower
    ) &&
    !/\b(post\s+a\s+task\s+to\s+hire|hire\s+a\s+student|i\s+have\s+₹?\d+.*need\s+someone)\b/i.test(
      lower
    );

  if (wantsToFindWork) {
    return {
      reply:
        'Open Find Tasks to browse student opportunities and apply for free. You are never charged to browse or apply. Once selected and the task completes, the 5% service provider fee is deducted from the listed budget.',
      intent: /\b(apply|application|proposal)\b|अर्ज/i.test(lower) ? 'apply_work' : 'find_work',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Find Tasks', target: 'Tasks' },
        { kind: 'navigate', label: 'My Applications', target: 'Applications' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(offer\s+(?:my\s+)?skills?|advertise\s+(?:my\s+)?skills?|sell\s+(?:my\s+)?skills?|list\s+(?:my\s+)?services?|i\s+can\s+(?:design|edit|code|build|write|shoot|create)|freelanc(?:e|ing)\s+profile|promote\s+my\s+talent)\b/i.test(
      lower
    ) &&
    !/\b(need\s+someone|hire|pay\s+someone)\b/i.test(lower)
  ) {
    return {
      reply: `You can list your ${
        skill || 'skills and services'
      } under Partner > Offer My Skills for ₹0 upfront. Add your headline, services, availability, and starting price (Free or Paid — 5% customer + 5% provider fee applies only on paid bookings).`,
      intent: 'offer_skills',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Offer My Skills', target: 'Offer Skills' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (
    /\b(partner|teammate|team\s+member|hackathon\s+team|cofounder|co-founder|collaborat(?:e|ion|or)|project\s+partner|club\s+team)\b|सोबती|पार्टनर|टीम/i.test(
      lower
    )
  ) {
    return {
      reply:
        'Open Partner to browse activities or select Find a Partner. Social plans are free. Only Skill Exchange allows paid work. Use Offer My Skills to list your services.',
      intent: 'find_partner',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Explore Partner', target: 'Partner' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (isAdTopic) {
    if (adDays !== null) {
      const quote = calculateCommissionQuote({ module: 'Ads', days: adDays });
      return {
        reply: `Banner ads cost ₹100/day + 18% GST. For ${adDays} day${
          adDays === 1 ? '' : 's'
        }, that is ${formatInrFromPaise(quote.baseAmountPaise)} base + ${formatInrFromPaise(
          quote.gstPaise
        )} GST = ${formatInrFromPaise(
          quote.customerTotalPaise
        )} total, payable only after admin approval. Review your ad draft in the Ad Builder (4:1 banner, e.g., 1600 × 400 px).`,
        intent: 'create_ad',
        language: 'en',
        inputLanguage,
        draftAction: {
          kind: 'draft',
          mode: 'create_ad',
          actionLabel: 'Open Ad Builder',
          title: 'Campus Banner Ad Campaign',
          description: q,
          suggestedBudgetInr: adDays,
          paymentRequiredBeforePublish: true,
          feeSummary: `${adDays} day${adDays === 1 ? '' : 's'} · ${formatInrFromPaise(
            quote.baseAmountPaise
          )} base + ${formatInrFromPaise(quote.gstPaise)} GST = ${formatInrFromPaise(
            quote.customerTotalPaise
          )} total`,
        },
        navActions: [{ kind: 'navigate', label: 'Open Ads', target: 'Ads' }],
        canEscalateToAdmin: false,
        aiPowered: false,
      };
    }

    return {
      reply:
        'To create a campus banner ad, open Ads and upload a 4:1 landscape image or video (recommended 1600 × 400 px). Ads cost ₹100/day + 18% GST and require admin approval before payment. How many days would you like your campaign to run?',
      intent: 'create_ad',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Open Ads', target: 'Ads' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  const wantsToPostTask =
    /\b(post\s+(?:a\s+)?task|create\s+(?:a\s+)?task|draft\s+(?:a\s+)?task|hire\s+(?:a\s+|someone|student)|need\s+someone|want\s+someone|pay\s+someone|task\s+post|task\s+kahan\s+post|post\s+karu|post\s+karna|task\s+banav|task\s+takaych|i\s+have\s+₹?\d+.*task|need\s+help\s+with)\b|टास्क\s+(?:पोस्ट|बनव|टाक)|काम\s+द्यायचे/i.test(
      lower
    );

  if (wantsToPostTask || (amount !== null && Boolean(skill) && !wantsToLearn)) {
    if (amount === null) {
      return {
        reply: `I can help prepare an editable task draft${
          skill ? ` for ${skill}` : ''
        }. What budget (in ₹) and deadline would you like to set? Paid tasks complete via PayU Hosted Checkout once configured; drafts stay private until verified.`,
        intent: 'post_task',
        language: 'en',
        inputLanguage,
        navActions: [{ kind: 'navigate', label: 'Open Tasks', target: 'Tasks' }],
        canEscalateToAdmin: false,
        aiPowered: false,
      };
    }

    const quote = calculateCommissionQuote({ module: 'Tasks', baseAmountPaise: amount * 100 });
    const title = skill ? `${skill} Task` : 'Campus Task Request';
    return {
      reply: `I prepared an editable draft for your ${formatInrFromPaise(
        quote.baseAmountPaise
      )} task. With the 5% customer fee (${formatInrFromPaise(
        quote.customerFeePaise
      )}), the total payable is ${formatInrFromPaise(
        quote.customerTotalPaise
      )}. Review the draft first. Test checkout keeps the task private and does not charge real money.`,
      intent: 'post_task',
      language: 'en',
      inputLanguage,
      draftAction: {
        kind: 'draft',
        mode: 'post_task',
        actionLabel: 'Review Draft & Checkout',
        title,
        description: q,
        suggestedBudgetInr: amount,
        paymentRequiredBeforePublish: true,
        feeSummary: `Base ${formatInrFromPaise(quote.baseAmountPaise)} + 5% customer fee (${formatInrFromPaise(
          quote.customerFeePaise
        )}) = ${formatInrFromPaise(quote.customerTotalPaise)} total`,
      },
      navActions: [{ kind: 'navigate', label: 'Browse Tasks', target: 'Tasks' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (/\b(saved\s+(?:listings?|items?|tasks?|tutors?|posts?)|my\s+saved|bookmarked|bookmarks)\b/i.test(lower)) {
    return {
      reply:
        'Open a section and select Saved next to search to view your bookmarked tasks, tutors, and partner listings.',
      intent: 'browse_free',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Open Saved', target: 'Saved' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (/\b(my\s+posts|my\s+listings|my\s+tasks|drafts|manage\s+listings)\b|माझी\s+पोस्ट/i.test(lower)) {
    return {
      reply:
        'Check My Tasks, Drafts, or Manage Listings inside Tasks, Learn, Partner, or Ads to view your posts, edit drafts, and track approval or payment status.',
      intent: 'payment_status',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'My Posts', target: 'My Posts' }],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  if (/\b(support|contact|help\s+centre|help\s+desk|admin|callback|ticket|madat)\b|मदत|सपोर्ट/i.test(lower)) {
    return {
      reply:
        'You can reach our team through Support Desk or send a question directly to Admin below. Share only your relevant listing or order reference ID — never share OTPs, PINs, or passwords.',
      intent: 'complaints_support',
      language: 'en',
      inputLanguage,
      navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
      canEscalateToAdmin: true,
      showSupportOptions: true,
      aiPowered: false,
    };
  }

  const mentionsOuts11 =
    /\b(outs11|task|tasks|gig|gigs|tutor|tutoring|learn|teach|partner|teammate|skill|skills|ad|ads|banner|campaign|fee|fees|commission|gst|payment|pay|refund|cancel|trash|draft|listing|message|chat|account|login|signup|profile|verify|campus|college|student|order|application|support|admin|report|safety|earn|work|hire)\b/i.test(
      lower
    );

  const lastAssistant = [...history].reverse().find((h) => h.role === 'assistant');
  if (
    !mentionsOuts11 &&
    lastAssistant &&
    /availability.*price|budget.*deadline|how many days/i.test(lastAssistant.text) &&
    (amount !== null || adDays !== null || /\b(online|on[\s-]?campus|hybrid|free|evening|morning|weekend)\b/i.test(lower))
  ) {
    if (/how many days/i.test(lastAssistant.text) && adDays !== null) {
      const quote = calculateCommissionQuote({ module: 'Ads', days: adDays });
      return {
        reply: `For ${adDays} day${adDays === 1 ? '' : 's'}, your banner ad is ${formatInrFromPaise(
          quote.baseAmountPaise
        )} base + ${formatInrFromPaise(quote.gstPaise)} GST = ${formatInrFromPaise(
          quote.customerTotalPaise
        )} total, payable only after admin approval.`,
        intent: 'calculate_ad_price',
        language: 'en',
        inputLanguage,
        navActions: [{ kind: 'navigate', label: 'Open Ads', target: 'Ads' }],
        canEscalateToAdmin: false,
        aiPowered: false,
      };
    }
    return {
      reply:
        'Got it! I can open the editor with your details so you can review everything before submitting. Paid drafts use secure PayU Hosted Checkout when enabled and stay private until verified, while free tutoring and collaborations are ₹0 upfront.',
      intent: 'clarify',
      language: 'en',
      inputLanguage,
      navActions: [
        { kind: 'navigate', label: 'Open Tasks', target: 'Tasks' },
        { kind: 'navigate', label: 'Offer Tutoring', target: 'Offer Tutoring' },
      ],
      canEscalateToAdmin: false,
      aiPowered: false,
    };
  }

  return {
    reply: OFF_TOPIC_REPLY,
    intent: 'off_topic',
    language: 'en',
    inputLanguage,
    navActions: [{ kind: 'navigate', label: 'Contact Support', target: 'Contact support' }],
    canEscalateToAdmin: true,
    showSupportOptions: true,
    aiPowered: false,
  };
}
