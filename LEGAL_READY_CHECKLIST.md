# OUTS11 — Legal & Pre-Launch Readiness Checklist

This checklist outlines practical legal, tax, compliance, and banking requirements before switching `OUTS11_ALLOW_LIVE_PAYMENTS` to `true` and accepting real student payments in India. **No entity, GSTIN, address, or registration is assumed or invented here.**

## 1. Business Entity & Banking
- [ ] Register formal legal entity (e.g., Sole Proprietorship, LLP, or Private Limited Company) appropriate for India operations.
- [ ] Open a dedicated Business Current Bank Account under the registered entity name.
- [ ] Complete Razorpay Merchant KYC verification using real entity PAN, bank details, and authorized signatory documents so live API keys (`rzp_live_*`) can be activated safely.

## 2. Tax & Financial Compliance
- [ ] Consult a Chartered Accountant (CA) regarding GST registration thresholds, TCS/TDS obligations for marketplaces, and platform fee invoicing format (`5% customer + 5% performer`, `18% GST on Ads`).
- [ ] Verify whether HSN/SAC codes and tax invoice numbering are required on customer & performer fee receipts before live launch.
- [ ] Configure official settlement & reconciliation accounting separating customer escrow/pass-through funds, platform commission revenue, Razorpay gateway MDR + GST charges, and refunds.

## 3. Policies & Statutory Disclosures (Published vs Pre-Live Updates)
- [x] **Terms & Conditions (`/terms`)**, **Privacy Policy (`/privacy`)**, **Refund & Cancellation Policy (`/refund-policy`)**, and **Contact & Grievance Desk (`/contact#support`)** are live as standalone public routes.
- [x] Grievance Officer named (`Sandesh Shinganakar`) with working support email (`sandesh.shingakar@nmiet.edu.in`) and customer care number (`+91 86689 16936`).
- [x] Explicit **18+ age gate**, **anti-academic-cheating**, and **zero-AI-payment-bypass** rules enforced across onboarding, listing validation, `/api/pricing/quote`, `/api/ai/agent`, and public policies.
- [x] **Ask OUTS11 AI Assistant**, **DPDP Act 2023 alignment notice**, **in-app notification scoping**, and **explicit user confirmation before Support Desk escalation** documented in `/terms`, `/privacy`, and `/refund-policy`.
- [ ] Before live commercial launch, add the registered legal entity name, registered business/correspondence address, and official CIN/GSTIN (if applicable) into `/terms`, `/privacy`, `/refund-policy`, and `/contact`.

## 4. Data Protection & Security (DPDP Act 2023 Readiness)
- [x] Private user-owned AI chat threads (`users/{uid}/aiChats`), relationally scoped `notifications`, automated OTP/PAN/Aadhaar/card blocking in `/api/ai/agent`, and Support Desk callback phone clearing on `Resolved` are implemented in code and `firestore.rules`.
- [ ] Finalize formal Student ID deletion schedule after verification and documented DPDP Data Fiduciary grievance SLA workflows for live commercial scale.
- [ ] Enable automated Firestore backups and configure Firebase Admin SDK service account credentials in secret manager if server-side webhook-to-Firestore synchronization is desired in live production.
- [ ] Ensure any uploaded Student IDs and private dispute/chat attachments are stored on encrypted persistent cloud storage with strict retention/access logging.

## 5. Payment Gateway Live Checklist
- [ ] Switch `RAZORPAY_KEY_ID` & `RAZORPAY_KEY_SECRET` from `rzp_test_*` to verified `rzp_live_*` keys ONLY after legal & tax steps above are complete.
- [ ] Configure live Razorpay Webhook pointing to `https://outs11.ai.studio/api/payments/razorpay/webhook` with live `RAZORPAY_WEBHOOK_SECRET` subscribed to `payment.captured`, `payment.failed`, `payment.authorized`, `refund.created`, `refund.processed`, and `refund.failed`.
- [ ] Perform 1 controlled ₹1–₹10 live smoke test (pay + refund) via admin before opening live checkout publicly.
