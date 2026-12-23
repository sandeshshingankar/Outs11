# OUTS11 — Architecture & Verification Walkthrough

## 1. Overview
This walkthrough documents the production upgrade completed on the existing OUTS11 campus marketplace (`Tasks`, `Learn`, `Partner`, `Ads`; `Rent` permanently excluded) across UI/UX polish, multilingual Ask OUTS11 AI (`@google/genai`), payment anti-bypass enforcement, confirmation-gated deletions, real-time scoped notifications, simplified messaging, and legal/security compliance.

## 2. Architecture Highlights
- **Multilingual AI Agent (`components/Guide.tsx` + `app/api/ai/agent/route.ts` + `lib/ai-agent-types.ts`)**:
  - Uses `@google/genai` `ai.interactions.create` with `gemini-4-hydrogen` and `User-Agent: aistudio-build`.
  - Supports English, Marathi (`मराठी`), Hindi (`हिन्दी`), and Roman Marathi, optional non-sensitive file attachments (`PNG/JPEG/WebP/PDF/TXT`), Firestore history under `users/{uid}/aiChats` (with local fallback when signed out), and interactive structured cards (`DraftProposalCard`, `ListingActionCard`, `EscalationCard`, `OpportunityPreview`, `NavSuggestion`).
  - Positioned cleanly as a floating bottom-right button (`fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40`), keeping the workspace toolbar uncluttered.
- **UI, Navigation & Messaging Cleanup (`DashboardView.tsx`, `PopupProvider.tsx`, `TrustModal.tsx`, `FeedbackWidget.tsx`)**:
  - Added GPU-lightweight `motion/react` animations and skeleton loaders across feed loading and transaction milestones.
  - Replaced scattered local alerts/confirms with centralized `PopupProvider` (`confirm`, `toast`) and real Firestore `notifications` + `NotificationCentre` across desktop and mobile headers.
  - Moved Trust & Safety to the bottom of the desktop sidebar above Profile (plus mobile shield icon) opening `TrustModal`; routed `FeedbackWidget` cleanly via Desktop Sidebar and Landing footer (`hideFloatingButton`); kept a single `Post Task` action next to `<TrashBin />` with no duplicate `+` buttons.
  - Removed the redundant desktop header `Messages` button and bottom `Messages` card; upgraded `Applications` (`Message`, `View Post`, `Withdraw` with confirmation) and `Saved` cards, plus inline `"Applied · status"` badges on Discover cards.
- **Safe Deletions (`TrashBin.tsx`, `MediaUploader.tsx`, `ListingDetailModal.tsx`, `app/admin/page.tsx`)**:
  - All destructive actions (`RemovePost`, `TrashBin` purge, `MediaUploader` remove, `Applications` withdraw, `Saved` remove, `Cancel` order/listing, admin user suspension/dispute/media cleanup) require explicit `usePopup().confirm(...)` confirmation and verify HTTP responses before mutating UI state.
  - Direct Firestore `deleteDoc` fallback is permitted strictly for unpaid, order-less drafts when `/api/trash` is unreachable (`503`).

# Security Summary
- **Zero-Bypass Payment Enforcement**: Ask OUTS11 (`Guide.tsx`) saves paid requests privately (`status: 'awaiting_payment'`, `isPublic: false`, `fundingStatus: 'unpaid'`) and requires Razorpay Test Checkout + server signature verification before publishing (`isPaidTaskPublicationAllowed` enforced in `firestore.rules`). Live payments stay hard-blocked (`OUTS11_ALLOW_LIVE_PAYMENTS=false`).
- **Sensitive Credential Filtering**: `/api/ai/agent` rejects OTP/PIN/password + digit sequences, PAN patterns, and 12–16 digit Aadhaar/card numbers with HTTP `400 SENSITIVE_INPUT` before calling the model.
- **Strict Rules & Relational Notification Scoping**: `firestore.rules` validates `users/{uid}/aiChats` (owner-only) and `notifications` (participant relationship verified across `listings`, `applications`, `transactions`, or `conversations`, or `isAdmin()`), while restricting client listing deletes exclusively to unpaid, order-less drafts.
- **Human Confirmation Gates**: AI never deletes listings, executes payments, or files admin Support Desk tickets without explicit button confirmation from the user.

## PoC Verification
Executed directly against the updated codebase on **18 Dec 2026**:

1. **Firestore Rules & Codebase ESLint**:
   - Command: `npx eslint firestore.rules && npx eslint .`
   - Result: Exit code `0` — `firestore.rules` (`0 errors, 0 warnings`); full workspace (`0 errors`, `2` pre-existing warnings in `components/LiveThread.tsx:35` and `storage.rules:18`).

2. **Dependency Vulnerability Audit**:
   - Command: `bun audit`
   - Result: `bun audit v1.4.5` — `No vulnerabilities found (checked 576 packages) [211.00ms]`.

3. **Route Handler & Compliance Runtime Checks (`npx tsx -e ...`)**:
   - `POST /api/pricing/quote` (`Tasks`, ₹1,000): HTTP `200`, `baseAmountPaise: 100000`, `customerTotalPaise: 105000`, `providerPayoutPaise: 95000`, `platformRevenuePaise: 10000`, HMAC `quoteToken` returned.
   - `POST /api/pricing/quote` (`Rent`, ₹500): HTTP `400`, `{ error: 'INVALID_MODULE', message: 'Unsupported service.' }`.
   - `POST /api/pricing/quote` (`Tasks` with `'Please take my exam tomorrow'`): HTTP `400`, `{ error: 'COMPLIANCE_BLOCKED', message: 'Academic exam cheating and exam impersonation are prohibited on OUTS11.' }`.
   - `GET /api/payments/config`: HTTP `200`, `testModeOnly: true`, `livePaymentsEnabled: false`, zero secret values exposed.
   - `POST /api/payments/razorpay/order` (unauthenticated): HTTP `401`, `{ error: 'UNAUTHORIZED', message: 'Verified student sign-in is required.' }`.
   - `POST /api/ai/agent` (`"My OTP is 482910"` and `"Here is my PAN ABCDE1234F"`): HTTP `400`, `{ error: 'SENSITIVE_INPUT' }` for both inputs.
   - `POST /api/ai/agent` (clean prompt in local shell without `GEMINI_API_KEY`): HTTP `503`, `{ error: 'AI_UNAVAILABLE' }` (fails closed safely; live LLM roundtrip requires `GEMINI_API_KEY` in AI Studio Secrets).
   - `validateMarketplaceCompliance`: clean `Tasks` text -> `{ allowed: true }`; `Rent` -> `{ allowed: false }`; exam cheating -> `{ allowed: false }`.
