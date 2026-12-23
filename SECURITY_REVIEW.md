# OUTS11 Security Review Notes

**Scope:** Practical code-level review of the changes made in this pass plus lint findings across the repository. This document does **not** certify full legal, regulatory, or penetration-test compliance.

## Verified Safeguards in Place

- **Test Mode Payment Lock:** `OUTS11_ALLOW_LIVE_PAYMENTS=false` remains unchanged. Payments operate in Razorpay Test Mode only; no live charges, real payouts, or manual UPI flows were added.
- **Server-Side Pricing Authority:** Both the UI and Ask OUTS11 derive task fees (5% customer + 5% provider), ad base prices (`₹100/day`), and 18% GST via `calculateCommissionQuote` in `lib/commission.ts`. Assistant replies cannot bypass pre-publication Razorpay checkout for paid listings.
- **Assistant Input & Output Protection (`app/api/ai/agent/route.ts`, `lib/assistant-engine.ts`):**
  - Blocks prompts containing OTPs, PINs, `password: <val>`, `password is <val>`, or 12–19 digit card/ID numbers with HTTP `400`.
  - Sanitizes conversation history (capped at 6 messages, 300 chars each, drops any sensitive strings).
  - Applies per-user / per-IP request throttling (`30` requests per window → HTTP `429`).
  - Blocks prompt-injection probes, competitor queries, and prohibited requests (including exam impersonation with optional qualifiers like `online`, `final`, `college`, `semester`) via `validateMarketplaceCompliance`.
  - Sets `store: false` on Gemini Interactions API calls and filters outputs to strip Devanagari/competitor leaks before returning to clients.
- **Auth & Access Controls:** Firebase Auth with email verification remains intact; `storage.rules` enforces UID-scoped writes, 25 MB size limits, allowed MIME types on `/public/{userId}/*`, and owner/admin-only access on `/private/{userId}/*`.
- **Off-Platform Payment Protection:** Ask OUTS11 and `components/LiveThread.tsx` warn users not to transact outside OUTS11 and route complaints to Messages Report / Support Desk.
- **Safe Output Handling:** No raw HTML injection (`dangerouslySetInnerHTML`) was added in any modified component; all replies render as plain React text nodes.
- **Secrets & Infra Untouched:** No API keys, secrets, IAM roles, billing settings, or Firebase project settings were modified or hardcoded.

## Static Analysis / Lint Findings (2 Pre-Existing Warnings, 0 Errors)

1. **`storage.rules:18` — `@firebase/security-rules/no-open-reads` (Warning):**
   - `match /public/{userId}/{fileName}` allows `allow read: if true;` so public listing and banner ad images can load for signed-out visitors.
   - **Follow-up consideration:** Ensure no private verification documents, chat attachments, or sensitive PDFs are ever uploaded to `/public/*` (they belong under `/private/{userId}/*`), and consider restricting or signing reads if business requirements change.
2. **`components/LiveThread.tsx:34` — `@next/next/no-img-element` (Warning):**
   - Uses a standard `<img>` tag to preview ephemeral client-side `URL.createObjectURL` chat attachments. Performance/bandwidth impact is limited to validated files under 700 KB.

## Manual / External Checks Still Required

- **Firebase Emulator Rules Suite:** Automated Firestore and Storage security rule tests against the local Firebase Emulator were not executed in this environment.
- **App Check & Production Monitoring:** Verify Firebase App Check enforcement, Cloud Run runtime environment variables, and abuse alerting before enabling real payments.
- **Live Payment Webhook & Reconciliation:** End-to-end Razorpay webhook signature verification, idempotent retries, and refund settlement must be tested with live/sandbox webhook delivery in an isolated staging environment.
- **Storage Bucket Audit:** Confirm uploaded assets follow the `/public` vs `/private` split in production before public launch.
- **Legal & Privacy Review:** Have qualified counsel review Terms, Privacy Policy, Refund & Cancellation Policy, GST handling, and student data retention rules prior to live commercial launch.
