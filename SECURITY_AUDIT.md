# OUTS11 — Security Audit

## 1. Executive Summary
This security audit covers OUTS11's authentication, Firestore authorization, Ask OUTS11 Gemini AI agent (`@google/genai`), payment processing (Razorpay Test Mode), deletion & trash safety, file uploads, scoped notifications, and dependency posture as of the current verified codebase.

## 2. Authentication & Session Controls
- **Email Verification & ID Token Sync**: Verified in `components/FirebaseProvider.tsx` — blocks reads/writes until `emailVerified === true`, refreshes token via `user.getIdToken(true)` on login and after verification checks, and sanitizes IDs before path construction.
- **Profile Creation Safety**: Atomic `runTransaction` guarantees single profile creation per UID without overwrites or redirect loops.
- **User Error Hygiene**: `lib/auth-errors.ts` translates Firebase Auth errors (`auth/user-token-expired`, `auth/requires-recent-login`, `auth/user-disabled`, network timeouts) into clear actions without surfacing raw Firebase strings.
- **Server Auth (`lib/server-auth.ts`)**: API routes authenticate Bearer Firebase ID tokens via Firebase Auth lookup + verified email check (`user.emailVerified`). Admin identity is checked consistently against the authoritative server admin check (`user.isAdmin`).

## 3. Payment, Webhook & Anti-Bypass Security
- **Zero-Bypass AI + UI Publication Rules**:
  - Ask OUTS11 (`components/Guide.tsx` + `/app/api/ai/agent/route.ts`) **never** auto-publishes paid tasks, paid tutoring requests, or paid partner requests (`isPublic: false`, `status: 'awaiting_payment'`, `fundingStatus: 'unpaid'`).
  - Both client creation modals (`CreateListingModal.tsx`, `Guide.tsx`) and Firestore rules (`isPaidTaskPublicationAllowed` in `firestore.rules`) block setting `isPublic: true` or `status: 'open'` on paid requests unless payment verification (`fundingStatus in ['verified', 'dev_mock_paid', 'sandbox_paid']`) is present, while keeping sandbox-funded items (`razorpay_test`) non-public (`isPublic == false`).
- **Live Payments Guardrail**: `OUTS11_ALLOW_LIVE_PAYMENTS=false` is strictly enforced in `lib/payment-config.ts` and `lib/razorpay-server.ts` (`LIVE_PAYMENTS_BLOCKED`, HTTP `403`) whenever `rzp_live_*` credentials appear. Only `rzp_test_*` Test Mode keys are accepted.
- **Secret Isolation**: `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `OUTS11_PRICING_SIGNING_SECRET`, and `GEMINI_API_KEY` are read strictly server-side from `process.env` and are never exposed in client components, `/api/payments/config`, `/api/admin/payments`, error payloads, or logs.
- **Timing-Safe HMAC Verification & Idempotency**:
  - Checkout verification (`/api/payments/razorpay/verify`) validates `HMAC-SHA256(keySecret, "${orderId}|${paymentId}")` using `crypto.timingSafeEqual`, plus live Razorpay Order + Payment API status/amount/currency checks.
  - Webhook handler (`/api/payments/razorpay/webhook`) validates `x-razorpay-signature` over the exact raw request body via `crypto.timingSafeEqual` and serializes ledger writes (`withLedgerLock`) deduplicated by `x-razorpay-event-id`.
- **Price & Compliance Integrity**: `/api/pricing/quote` and `/api/ai/agent` enforce 5% + 5% (or 18% GST for Ads) integer paise calculations, reject discontinued `Rent` requests (`400 INVALID_MODULE`), and reject academic-cheating or prohibited terms (`400 COMPLIANCE_BLOCKED`).

## 4. Ask OUTS11 AI Security (`gemini-4-hydrogen` / `ai.interactions.create`)
- **SDK & Transport Compliance**: Uses `@google/genai` `ai.interactions.create` with model `gemini-4-hydrogen` and `User-Agent: aistudio-build` in `/app/api/ai/agent/route.ts`.
- **Sensitive Input Blocking**: Prompts containing OTP/CVV/PIN/password + digits, PAN numbers (`[A-Z]{5}\d{4}[A-Z]`), or 12–16 digit Aadhaar/card sequences are rejected pre-LLM with HTTP `400 SENSITIVE_INPUT`.
- **Rate Limiting & Attachment Constraints**: In-memory per-UID throttling (`25 req/min`, HTTP `429`), strict attachment MIME allow-lists (`png/jpeg/webp/pdf/plain`), and `store: false` on interactions.
- **Human-in-the-Loop Confirmations**: AI tool calls (`prepare_listing_draft`, `prepare_edit_or_cancel_action`, `prepare_admin_escalation`) only render interactive preview cards; checkout, deletion/cancellation, and Support Desk ticket creation execute only on explicit user click.

## 5. Access Control, Deletion & Firestore Security Rules
- **`firestore.rules` Integrity**: Verified with `npx eslint firestore.rules` (`0 errors, 0 warnings`). Strict schema allow-lists (`hasOnly`), ownership checks, `email_verified` enforcement, immutable terminal transaction state guards (`Settled`, `Refunded`, `Cancelled`), and admin separation remain enforced.
- **AI Chat & Notification Isolation**:
  - `users/{uid}/aiChats/{chatId}` enforces strict owner-only read/write/delete (`isVerifiedUser() && isOwner(userId)`).
  - `notifications/{notificationId}` enforces relational validation (`canSendNotification`): non-admin senders can only notify recipients who share a `listings`, `applications`, `transactions`, or `conversations` record, preventing cross-user notification spam.
- **Trash & Unpaid Draft Deletion Safety**: `TrashBin.tsx` and `ListingDetailModal.tsx` use explicit confirmation popups (`PopupProvider`), verify server HTTP responses, and restrict direct client `deleteDoc` fallback on `/api/trash` `503` exclusively to unpaid, order-less drafts (`status in ['draft', 'awaiting_payment'] && fundingGateway == 'none' && fundingStatus in ['unpaid', 'not_required'] && !exists(transactions/$(listingId))`).
- **Admin Endpoints (`/api/admin/payments`)**: Rejects unauthenticated (`401`) and non-admin (`403`) callers before reading server ledger telemetry. Self-verification (`uid === user.uid`) is blocked in the Admin Console UI.

## 6. Dependency & Static Analysis Findings (`bun audit` & `eslint`)
- **`bun audit`**: `bun audit v1.4.5` checked **576 packages** and reported **0 vulnerabilities found**.
- **`eslint`**:
  - `npx eslint firestore.rules`: **0 errors, 0 warnings**.
  - `npx eslint .`: **0 errors, 2 warnings** — `components/LiveThread.tsx` line 35 (`@next/next/no-img-element` on signed chat image preview) and `storage.rules` line 18 (`@firebase/security-rules/no-open-reads`, which applies only if public reads are enabled in Firebase Storage).

## 7. Known Architectural & Environment Limitations (Disclosed Honestly)
- **Server-Side Webhook-to-Firestore Sync**: Because this project is provisioned without a Firebase Admin SDK service account private key (`GOOGLE_APPLICATION_CREDENTIALS` / `FIREBASE_SERVICE_ACCOUNT_JSON`) in server env, `/api/payments/razorpay/webhook` persists every verified payment and refund authoritatively to the server ledger (`.outs11-storage/razorpay-ledger.json`) and returns `firestoreSyncBlocked: true`. Client checkout verification (`/api/payments/razorpay/verify`) uses the authenticated student's Firebase ID token to commit the Firestore update.
- **AI Key Requirement**: `/api/ai/agent` requires `GEMINI_API_KEY` in server environment variables; when absent (such as local test runner environments without Secrets injected), it fails closed with HTTP `503 AI_UNAVAILABLE`.
