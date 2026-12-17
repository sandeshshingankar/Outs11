# OUTS11 — Security Audit

## 1. Executive Summary
This security audit covers OUTS11's authentication, Firestore authorization, payment processing (Razorpay Test Mode), file uploads, chat safety, and dependency posture as of the current verified codebase.

## 2. Authentication & Session Controls
- **Email Verification & ID Token Sync**: Verified in `components/FirebaseProvider.tsx` — blocked reads/writes until `emailVerified === true`, refreshes token via `user.getIdToken(true)` on login and after verification checks, and sanitizes IDs before path construction.
- **Profile Creation Safety**: Atomic `runTransaction` guarantees single profile creation per UID without overwrites or redirect loops.
- **User Error Hygiene**: `lib/auth-errors.ts` translates Firebase Auth errors (including `auth/user-token-expired`, `auth/requires-recent-login`, `auth/user-disabled`, and network timeouts) into clear actions without surfacing raw Firebase strings.
- **Server Auth (`lib/server-auth.ts`)**: API routes authenticate Bearer Firebase ID tokens via Firebase Auth lookup + verified email check (`user.emailVerified`). Admin identity is checked consistently against the authoritative server admin check (`user.isAdmin`).

## 3. Payment & Webhook Security
- **Live Payments Guardrail**: `OUTS11_ALLOW_LIVE_PAYMENTS=false` is strictly enforced in `lib/payment-config.ts` and `lib/razorpay-server.ts` (`LIVE_PAYMENTS_BLOCKED`, HTTP `403`) whenever `rzp_live_*` credentials appear. Only `rzp_test_*` Test Mode keys are accepted unless explicitly unlocked later.
- **Secret Isolation**: `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `OUTS11_PRICING_SIGNING_SECRET` are read strictly server-side from `process.env` and are never exposed in client components, `/api/payments/config`, `/api/admin/payments`, error payloads, or logs.
- **Timing-Safe HMAC Verification**:
  - Checkout verification (`/api/payments/razorpay/verify`) validates `HMAC-SHA256(keySecret, "${orderId}|${paymentId}")` using `crypto.timingSafeEqual`, plus live server-to-server Razorpay Order + Payment API status/amount/currency checks.
  - Webhook handler (`/api/payments/razorpay/webhook`) validates `x-razorpay-signature` over the exact raw request body via `crypto.timingSafeEqual`.
- **Idempotency & Replay Protection**:
  - Exclusive lockfile serialization (`withLedgerLock` in `lib/razorpay-server.ts`) deduplicates deliveries by `x-razorpay-event-id`.
  - Prevents over-refunding (`cumulativeRefunded > expectedAmountPaise -> 400 REFUND_AMOUNT_EXCEEDS_ORDER`), prevents refunding unpaid/cancelled orders (`409 REFUND_FOR_UNPAID_ORDER`), and preserves terminal refund states against stale late `payment.failed` or `payment.captured` webhooks.
- **Price Integrity**: Server endpoints recompute expected 5% + 5% (or 18% GST for Ads) integer paise totals via `computeExpectedRazorpayAmountPaise` and reject tampered client amounts.

## 4. Access Control & Firestore Security Rules
- **`firestore.rules` Integrity**: Verified with `npx eslint firestore.rules` (`0 errors, 0 warnings`). Strict schema allow-lists (`hasOnly`), ownership checks, `email_verified` enforcement, `isPaidTaskPublicationAllowed` preventing unpaid public task bypass, and immutable terminal transaction state guards (`Settled`, `Refunded`, `Cancelled`) remain intact.
- **Admin Endpoints (`/api/admin/payments`)**: Rejects unauthenticated (`401`) and non-admin (`403`) callers before reading server ledger telemetry.
- **Test Isolation**: Admin listing moderation (`handleModerateListing`) explicitly keeps `razorpay_test`, `draft`, `awaiting_payment`, and `cancelled` items non-public (`isPublic: false`). Self-verification (`uid === user.uid`) is blocked in the Admin Console UI.

## 5. Dependency & Rule Findings (`bun audit` & `eslint`)
- `bun audit` reported **27 transitive build/CSS toolchain advisories** (`postcss@8.5.35` / `@tailwindcss/postcss` > `tar@7.5.24`) within Next.js / Tailwind build tooling (non-runtime browser dependencies in standard managed hosting builds). Upgrade Next.js / Tailwind CSS minor/patch releases in a dedicated dependency maintenance window.
- `eslint .` exited cleanly with **0 errors** and **1 pre-existing warning** in `storage.rules` line 18 (`@firebase/security-rules/no-open-reads`), which applies only if public reads on designated assets are enabled in Firebase Storage.

## 6. Known Architectural Limitation (Disclosed Honestly)
- **Server-Side Webhook-to-Firestore Sync**: Because this Firebase project is provisioned without a Firebase Admin SDK service account private key (`GOOGLE_APPLICATION_CREDENTIALS` / `FIREBASE_SERVICE_ACCOUNT_JSON`) in server env, `/api/payments/razorpay/webhook` persists every verified payment and refund authoritatively to the server ledger (`.outs11-storage/razorpay-ledger.json`) and returns `firestoreSyncBlocked: true`. Client checkout verification (`/api/payments/razorpay/verify`) uses the authenticated student's Firebase ID token to commit the Firestore update atomically. Adding a Firebase Admin service account later unlocks background webhook-to-Firestore sync.
