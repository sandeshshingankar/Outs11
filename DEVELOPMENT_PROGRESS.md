# OUTS11 — Development Progress & UPI Gateway Setup

## Completed Tasks (Verified)

1. **UPI Gateway REST Integration (`mynkdev-21/upi-gateway`)**:
   - `GET /api/payments/config`: Reports active server gateway mode (`upi_gateway`, `upi_gateway_sandbox`, `dev_mock`, or `disabled`) and configuration guidance without exposing secrets.
   - `POST /api/payments/upi-gateway/order`: Calls external `POST /api/v1/orders` with `X-Api-Key` / `X-Api-Secret`, computes 5% buyer + 5% performer commission fees server-side, enforces payer ownership (`401`/`403`), prevents duplicate orders/publication (`409 ALREADY_PAID`), and safely validates upstream URLs/amounts/currency (`INR`).
   - `GET /api/payments/upi-gateway/status`: Polls external `GET /api/v1/orders/{id}`, handles wrapped and unwrapped response payloads, updates the server ledger, and signs time-bound `settlementProofToken`s via HMAC-SHA256.
   - `GET /api/payments/upi-gateway/accounts`: Connects to external `GET /api/v1/accounts` when configured.
   - `POST /api/payments/upi-gateway/webhook`: Verifies timestamped `X-Signature: t=<unix>,v1=<hex>` HMAC-SHA256 signatures within a 5-minute window, supports both `UPI_GATEWAY_WEBHOOK_SECRET` and optional `UPI_GATEWAY_SANDBOX_WEBHOOK_SECRET` with strict sandbox-vs-live isolation, deduplicates `event_id` deliveries, blocks amount/reference tampering, and handles late `order.paid` deliveries cleanly.
   - `POST /api/payments/upi-gateway/simulate`: Simulates `order.paid`, `order.expired`, and `order.failed` events exclusively in non-production dev mode (`NODE_ENV !== 'production'`).
   - `POST /api/payments/upi-gateway/refund`: Issues/records duplicate-safe refunds (`dev_mock_refunded`, `sandbox_refunded`, `refund_processing`, `refunded`).
2. **Direct UPI Checkout & Automatic Task Publication**:
   - Implemented `UpiPaymentPanel` with dynamic UPI QR (`qrcode`), PhonePe (`phonepe://`), Google Pay (`tez://`), Paytm (`paytmmp://`), BHIM/Any UPI (`upi://`), external checkout links, automatic polling, and expired/failed retry controls.
   - Integrated `UpiPaymentPanel` across **Create Task (`Pay & Post Task`)**, **Listing Details (Unpaid Drafts)**, **Orders (`TransactionWorkspaceModal`)**, and **Sponsored Ads (`DashboardView`)**.
   - Paid tasks automatically transition to `status: 'open'`, `isPublic: true` immediately upon verified payment without manual admin approval.
3. **Task Cancellation & Refund Workflow**:
   - Implemented `POST /api/listings/[id]/cancel` enforcing ownership (`403`), duplicate cancellation/refund protection (`409`), ₹0-fee immediate draft/unpaid cancellation, automatic full refund initiation for funded unassigned tasks, and Order workflow routing for `in_progress` assigned tasks.
   - Fixed UI error handling (`getFriendlyFirestoreMessage`) so permission or sync failures display cleanly inline instead of uncaught throws.
4. **Private Server Signing Secret & Security Rules**:
   - Generated and persisted a private `0600` CSPRNG HMAC signing key in `.outs11-storage/.outs11-signing.key` via `getSigningSecret()`.
   - Updated and deployed `firestore.rules` (including `sandbox_refunded` states and `cancelled`/`completed` status entries in `activities`).

---

## Verified Test Results

| Verification Check | Outcome |
| :--- | :--- |
| Production Build (`npm run build`) | Passed (0 errors) |
| ESLint & React Hooks Check (`npm run lint`) | Passed (0 errors) |
| Firestore Security Rules Lint (`npx eslint firestore.rules`) & Deploy (`fax.DeployRules`) | Passed & deployed |
| Upstream REST Mock E2E (`createUpstreamUpiOrder`, `fetchUpstreamUpiOrder`, `fetchUpstreamUpiAccounts`) | Passed (Sandbox `test_key_*` flow verified) |
| HMAC Webhook & Cross-Environment Protection (`verifyUpiGatewayWebhookSignature`, `applyVerifiedWebhookEvent`) | Passed (sandbox payload rejected on live orders; tampered amount rejected; duplicates deduplicated) |
| Settlement Proof Token & Refund Idempotency (`verifySettlementProofToken`, `recordTrackedOrderRefund`) | Passed (duplicate refunds blocked) |
| Live Next.js HTTP Checks (`http://127.0.0.1:3000`) | Passed (`/api/payments/config` 200, `/dashboard` 200, unauthenticated order/status/accounts/simulate/cancel 401) |

---

## Container Limitation & Blockers

1. **PHP 8.2+ / Laravel 12 / MySQL Not Available in Container**:
   - Verified runtime binaries (`which php composer mysql mariadb sqlite3 docker`): only Node.js (`v22.24.0`), `npm`, `git`, `curl`, and `unzip` are installed.
   - Therefore, the separate `mynkdev-21/upi-gateway` PHP/Laravel/MySQL service cannot run locally or be deployed from inside this Next.js container.
2. **Real Merchant Credentials & Official Provider Approval**:
   - Production live UPI payments stay safely disabled (`mode: "disabled"` in `NODE_ENV=production`) until you host the gateway externally, link an approved merchant VPA / Paytm PG / PhonePe PG account (not a personal savings UPI account), and add real server environment variables.
