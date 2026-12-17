# OUTS11 — Founder Engineering & QA Report

## 1. Current Platform State
**OUTS11 is ready for controlled Razorpay Test Mode & verified beta testing**, with **live real-money transactions intentionally locked (`OUTS11_ALLOW_LIVE_PAYMENTS=false`)** until legal entity registration, merchant KYC, GST/tax review, and persistent webhook-to-Firestore Admin SDK sync are in place.

- **Build & Code Health**: Zero TypeScript errors (`tsc --noEmit`), clean production Next.js build (`npm run build`), zero ESLint errors (`npm run lint`), clean `firestore.rules` lint (`npx eslint firestore.rules`), and 14/14 unit + route handler assertions passing.
- **Website & Branding**: Preserved existing design, landing CTAs (`Log In`, `Sign Up`, `Dashboard`), verified public pages (`/terms`, `/privacy`, `/refund-policy`, `/contact#support`), and existing Firebase project (`ai-studio-4b24b7b5-48ce-4432-aa74-32131709bf29`).

## 2. Key Bugs Found & Resolved in This Cycle
1. **Razorpay `CANCELLED` Order State Gap**: Dismissed Checkouts previously remained `CREATED` in server state instead of `CANCELLED`. Fixed in `lib/razorpay-server.ts` and `/api/payments/razorpay/fail` to complete the canonical 9-state lifecycle (`CREATED`, `PENDING`, `PAID`, `FAILED`, `CANCELLED`, `REFUND_PENDING`, `PARTIALLY_REFUNDED`, `REFUNDED`, `REFUND_FAILED`) and safely guard unpaid cancelled orders from refund webhooks.
2. **Task Cancellation Refund Status & Test Mode Sync**: `/api/listings/[id]/cancel` previously returned generic refund strings that could violate `firestore.rules` `fundingStatus` checks and missed `orderState`. Fixed to emit `'sandbox_refunded'` for Test Mode, commit cancellation server-side cleanly, and return complete status fields.
3. **Production Build `razorpay_test` Transaction Refund Block**: `/api/transactions/[id]/transition` previously rejected Test Mode refund completions when `NODE_ENV=production`. Fixed to verify tracked `razorpay_test` ledger orders directly regardless of build environment while continuing to block unverified/live shortcuts.
4. **Free Partner Meetup Cancellation in `In Progress`**: Added `'In Progress' -> 'Cancelled'` exclusively for `isFreePartner` (`₹0`) collaborations and admins in `lib/transactions.ts`.
5. **Admin Listing Moderation Leak Risk**: Fixed `handleModerateListing` in `app/admin/page.tsx` so approving a `razorpay_test` or draft/unpaid listing never flips `isPublic` to `true` on the public marketplace.
6. **Onboarding & Session Expiry Edges**: Guarded `/onboarding` for signed-out or unverified visitors so goals are never dropped silently, and added clear user guidance for `auth/user-token-expired`, `auth/requires-recent-login`, and `auth/user-disabled` in `lib/auth-errors.ts`.

## 3. New Operational, Safety & Financial Tools Added
- **Admin Payments & Financial Telemetry (`/api/admin/payments` + `app/admin/page.tsx`)**:
  - Dedicated **Payments & Refunds** tab displaying all 9 order states, webhook deduplication logs, and explicit **Test Mode vs Real** separation.
  - Honest Net Revenue calculation: `Gross Commission (5%+5%) − Estimated Gateway Charges (~2.36% MDR+GST) − Refund Adjustments = Estimated Net Revenue`.
  - Daily & Monthly gateway breakdown, Pending Student ID filter, self-verification block, and Reports/Appeals moderation actions (`Reviewed`, `Action Taken`, `Dismiss`).
- **Chat Off-Platform Payment Protection (`lib/safety.ts`, `components/MessagesModal.tsx`)**:
  - Advisory detector warns on WhatsApp payment cues, UPI handles, external payment links, and bypass phrases (*"Keep your transaction on OUTS11 for payment records, support and dispute assistance."*), with per-message **Report message**, **Report off-platform payment**, and **Moderation Appeal** actions (never auto-banning students).
- **TEST-ONLY Cancellation Fee Simulator (`lib/commission.ts`, `components/TransactionWorkspaceModal.tsx`)**:
  - Interactive simulator demonstrating the 2% (max ₹30) post-acceptance model and full ₹0 exemptions while keeping all real cancellation fees disabled (`₹0`).

## 4. Honest Gaps & Next Non-Code / Ops Actions Required Before Live Money
1. **Browser & End-to-End Secret Runtime Test**: Because container Secrets (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`) are injected in the deployed preview runtime rather than CLI shell env, run 1 end-to-end Razorpay Test Mode checkout -> verify -> cancel/refund smoke test directly in the preview browser after deploying.
2. **Server Webhook-to-Firestore Admin Sync**: Currently webhooks record authoritatively to `.outs11-storage/razorpay-ledger.json` while Firestore writes happen via authenticated client ID token; adding a Firebase Admin SDK service account + persistent DB storage (or Firestore Admin collection) is recommended before scaling to live traffic.
3. **Legal & KYC Completion**: Complete entity registration, GST/CA consultation, Razorpay KYC, and formal legal disclosures (`LEGAL_READY_CHECKLIST.md`) before ever setting `OUTS11_ALLOW_LIVE_PAYMENTS=true`.
4. **Dependency Maintenance**: Schedule a Next.js / Tailwind CSS patch update to resolve the 27 transitive `postcss` / `tar` advisories reported by `bun audit`.
