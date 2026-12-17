# OUTS11 — Payment Integration Architecture (Razorpay Test Mode)

## 1. Active Gateway Configuration
- **Mode**: Razorpay Test Mode (`razorpay_test`) when `RAZORPAY_KEY_ID` (`rzp_test_*`) and `RAZORPAY_KEY_SECRET` are configured in server Secrets while `OUTS11_ALLOW_LIVE_PAYMENTS=false`.
- **Live Safeguard**: If `rzp_live_*` keys are ever present while `OUTS11_ALLOW_LIVE_PAYMENTS` is `'false'` (or unset), all payment order/verify/refund/webhook calls reject with HTTP `403 LIVE_PAYMENTS_BLOCKED`.
- **Frontend Discovery**: `GET /api/payments/config` exposes safe capability flags (`configured`, `razorpayConfigured`, `mode`, `livePaymentsEnabled`) and **never** returns secrets.

## 2. Canonical 9-State Order Lifecycle (`lib/razorpay-server.ts`)
| State | Meaning | Legacy Status |
| :--- | :--- | :--- |
| `CREATED` | Server created Razorpay order (`order_*`) awaiting checkout | `created` |
| `PENDING` | Customer authorized payment; capture confirmation pending | `pending` |
| `PAID` | Verified via HMAC + Razorpay API and/or `payment.captured` webhook | `paid` |
| `FAILED` | Payment failed at gateway or during verification | `failed` |
| `CANCELLED` | Customer dismissed Checkout before paying (`POST /api/payments/razorpay/fail`) | `cancelled` |
| `REFUND_PENDING` | Refund created at Razorpay, awaiting bank settlement | `refund_processing` |
| `PARTIALLY_REFUNDED` | Partial cumulative refund processed (`< expectedAmountPaise`) | `partially_refunded` |
| `REFUNDED` | Full cumulative refund processed (`== expectedAmountPaise`) | `refunded` |
| `REFUND_FAILED` | Refund initiation failed (order remains retryable/audited) | `refund_failed` |

## 3. End-to-End Flows
### A. Paid Task Pre-Publication (`Pay & Post Task`)
1. Client saves draft/unpaid task (`status: 'awaiting_payment'`, `isPublic: false`) and requests `POST /api/payments/razorpay/order` (`purpose: 'listing'`).
2. Server verifies authenticated Firebase user + ownership + recomputes exact integer-paise 5% commission quote (`computeExpectedRazorpayAmountPaise`).
3. Client opens Razorpay Checkout (`lib/razorpay-client.ts` loading `checkout.razorpay.com/v1/checkout.js`).
   - Dismissed -> calls `POST /api/payments/razorpay/fail` -> records `'CANCELLED'`; task stays draft/unpaid; next retry creates a fresh order.
4. Payment succeeds -> client calls `POST /api/payments/razorpay/verify`:
   - Verifies timing-safe HMAC-SHA256 (`orderId|paymentId`) with `RAZORPAY_KEY_SECRET`.
   - Fetches authoritative `/v1/orders/{id}` and `/v1/payments/{id}` from Razorpay (auto-capturing `authorized` if needed).
   - Verifies INR currency + exact paise match + zero duplicate verified payments.
   - Commits `listings/{id}` via `commitFirestoreDocWriteDetailed` with `status: 'open'`, `fundingStatus: 'sandbox_paid'` (in Test Mode, isolated with `isPublic: false`), no manual admin approval required.

### B. Orders (`Awaiting Payment` -> `In Progress`) & Sponsored Ads (`approved_unpaid` -> Paid)
- Follow the exact same `order` -> `Checkout` -> `verify` flow (`purpose: 'transaction'` or `purpose: 'ad'`).
- Paid `razorpay_test` transactions move to `In Progress` (`paymentStatus: 'sandbox_paid'`); test ads stay `status: 'paused'` and are excluded from public feeds.

### C. Cancellation & Full ₹0-Fee Refunds
- **Task Cancellation (`POST /api/listings/[id]/cancel`)**:
  - Unpaid/draft tasks cancel immediately (`₹0` fee).
  - Assigned (`in_progress`) tasks return `409 REQUIRES_TRANSACTION_WORKFLOW` so students cancel/dispute inside the Order Workspace.
  - Funded unassigned tasks invoke `processRazorpayRefund()`, persist `sandbox_refunded` / `refund_processing`, and prevent duplicate refunds (`409 DUPLICATE_REFUND_BLOCKED`).
- **Transaction Cancellation (`POST /api/payments/razorpay/refund` + `/api/transactions/[id]/transition`)**:
  - Free `Partner` meetups can cancel in `'In Progress'` directly at `₹0` fee.
  - Paid transactions require a cancellation reason post-acceptance and trigger `processRazorpayRefund()`, completing cleanly in both dev & production builds when the ledger confirms `REFUNDED` in Test Mode.

## 4. Webhook Endpoint (`/api/payments/razorpay/webhook`)
- Validates `x-razorpay-signature` over raw JSON text + requires `x-razorpay-event-id`.
- Serializes updates via atomic lockfile (`withLedgerLock`) and deduplicates repeat deliveries (`status: 'already_processed'`).
- Handles `payment.captured`, `payment.authorized`, `payment.failed`, `refund.created`, `refund.processed`, and `refund.failed` out-of-order safely.

## 5. TEST-ONLY Cancellation Fee Simulator (`lib/commission.ts` & `TransactionWorkspaceModal.tsx`)
- Simulates `2%` of base amount capped at `₹30` (e.g., `₹1,000` task -> `₹1,050` paid -> `₹20` simulated fee -> `₹1,030` simulated refund) strictly for unilateral post-acceptance customer cancellations.
- Full `₹0` exemptions applied for pre-selection, provider-initiated, mutual agreement, provider non-performance, safety concerns, fraud, technical failures, and disputes.
- Real cancellation fees remain **₹0 / disabled** everywhere in production code.
