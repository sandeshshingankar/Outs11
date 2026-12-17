# OUTS11 — Deployment & Operations Guide

## 1. Environment Variables (AI Studio Secrets / Hosting Env)
Set secrets **only** in server-side Secrets (never prefix secrets with `NEXT_PUBLIC_` and never commit them to git):

| Variable | Recommended Value (Staging / Test) | Purpose |
| :--- | :--- | :--- |
| `RAZORPAY_KEY_ID` | `rzp_test_...` | Enables Razorpay Test Mode order creation & Checkout |
| `RAZORPAY_KEY_SECRET` | `<test key secret>` | Server-side API auth & timing-safe HMAC verification |
| `RAZORPAY_WEBHOOK_SECRET` | `<webhook secret>` | Verifies `x-razorpay-signature` on webhook deliveries |
| `OUTS11_PRICING_SIGNING_SECRET` | `<32+ char random secret>` | Signs internal pricing / settlement tokens |
| `OUTS11_ALLOW_LIVE_PAYMENTS` | `false` | Strictly blocks `rzp_live_*` transactions & webhooks |

*(Optional for server-side Admin Firestore sync from background webhooks)*: Configure Firebase Admin SDK credentials if migrating ledger sync away from client-token persistence.

## 2. Build & Verification Commands
Run before every release:
```bash
npx next typegen && npx tsc --noEmit
npx eslint firestore.rules
npm run lint
npm run build
```

## 3. Firebase Configuration & Security Rules
- Active Firebase project/database config lives in `firebase-applet-config.json` (Firestore database ID: `ai-studio-4b24b7b5-48ce-4432-aa74-32131709bf29`).
- Do **not** deploy relaxed rules. If modifying `firestore.rules`, always run `npx eslint firestore.rules` first and deploy via the Firebase integration workflow.

## 4. Razorpay Dashboard Webhook Configuration (Test Mode)
1. Open **Razorpay Dashboard (Test Mode)** -> **Developers** -> **Webhooks**.
2. Set Webhook URL to: `https://outs11.ai.studio/api/payments/razorpay/webhook`
3. Enter the exact secret matching `RAZORPAY_WEBHOOK_SECRET`.
4. Enable events:
   - `payment.authorized`
   - `payment.captured`
   - `payment.failed`
   - `refund.created`
   - `refund.processed`
   - `refund.failed`

## 5. Persistent Storage Note (`.outs11-storage`)
Server-side payment idempotency records live in `.outs11-storage/razorpay-ledger.json` (atomic lockfile updates) and uploaded media files live under `.outs11-storage/` (overridable via `OUTS11_STORAGE_DIR`). In multi-instance or ephemeral container deployments, mount `.outs11-storage` onto a persistent volume or migrate `.outs11-storage/razorpay-ledger.json` to an external database / Firestore Admin SDK collection before high-volume production traffic.
