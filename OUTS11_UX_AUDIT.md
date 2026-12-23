# OUTS11 UX Audit Report

**Scope:** Non-destructive UX, navigation, copy, pricing display, accessibility, and English-only consistency pass across the existing OUTS11 Next.js App Router application. No project recreation, deployment, billing, IAM, secret, or live payment changes were performed.

## Confirmed Issues Found & Fixed

| Area | Issue Found | Fix Applied | File(s) |
| --- | --- | --- | --- |
| **Ask OUTS11 Assistant** | Non-English/fallback replies, invented default budgets/days, missed Hinglish/Roman Marathi/Devanagari intents, compliance field mismatch (`ok` vs `allowed`), invalid `response.outputs` and popup tone `'danger'`. | Rebuilt centralized deterministic engine with 25+ intents, Devanagari digit normalization, explicit English-only replies, zero invented amounts/durations, strict topic/competitor/prompt-injection/safety guards, bounded history sanitization, `AbortController` cancel, Retry, and `Send to Admin` escalation. | `lib/assistant-engine.ts`, `app/api/ai/agent/route.ts`, `components/Guide.tsx`, `lib/commission.ts` |
| **Ads Pricing Display (GST Mismatch)** | Headline total showed base amount (`₹300`) while breakdown showed GST-inclusive total (`₹354` for 3 days). | Headline now displays `quote.customerTotalPaise` (`Total payable (X days, incl. 18% GST)`, e.g., `₹354`) with `Base ₹300 + GST (18%) ₹54` immediately below. Updated modal styling to charcoal/slate/cyan (`#1C1C26` / `#2B2B38` / `#38BDF8`). | `components/AdsCampaignModal.tsx` |
| **Duplicate Create / Action Buttons** | Duplicate `Post Task`, `Learn a Skill`, `Teach a Skill`, `Post Requirements`, and `Create Ad` triggers appeared simultaneously in tabs, header bars, inline panels, and empty states. | Consolidated to one contextual header action per module (`Tasks` → `Post Task`, `Learn` → `Offer Tutoring`, `Partner` → `Create Listing`, `Ads` → `Create Ad` opening the ad modal) and removed duplicate tab/inline/empty-state buttons. | `components/DashboardView.tsx` |
| **Landing Page Navigation & Footer** | Missing clear public nav links, mobile drawer, hero Test Mode disclosure, 5-step flow, and complete footer links; 320px header overflowed horizontally (`335 / 320`). | Added responsive navbar (`Tasks`, `Learn`, `Partner`, `Advertise`, `How It Works`, `Log In`, `Sign Up`) with mobile drawer, primary `Sign Up` + secondary `Explore Opportunities` CTAs, visible Test Mode disclosure under the hero, 5-step How It Works, 9 footer items, and `min-[380px]` compact wordmark/buttons to eliminate 320px overflow. | `components/LandingView.tsx` |
| **Mobile Dashboard Header Overlap** | On 320px screens, `Post Task` clipped into the `OUTS11` wordmark. | Added compact mobile action labels (`Post` / `Tutor` / `Create` / `Ad`) and `min-w-0 overflow-hidden` on the mobile wordmark wrapper. | `components/DashboardView.tsx` |
| **Ads Reduced-Motion Support** | Autoplaying header banner videos did not honor user `prefers-reduced-motion: reduce` preferences. | Added a `matchMedia('(prefers-reduced-motion: reduce)')` listener that automatically pauses banner videos for reduced-motion users. | `components/HeaderAds.tsx` |
| **Auth Support Visibility** | Login and Register pages lacked a visible direct support link. | Added visible `Need help? Contact Support` (`/contact#support`) link on both pages. | `app/login/page.tsx`, `app/register/page.tsx` |
| **Live Chat Palette Alignment** | Legacy bubble colors clashed with the charcoal/electric-purple dashboard palette. | Aligned outgoing/incoming chat bubbles to `#8B5CF6` / `#1C1C26` with `#2E2E3E` borders and `#FDBA74` off-platform warning color. | `components/LiveThread.tsx` |
| **Prohibited Content Rule** | Exam impersonation check missed optional qualifiers such as `"online exam"` / `"semester exam"`. | Expanded pattern in `PROHIBITED_CONTENT_PATTERNS` to match optional qualifiers (`online`, `final`, `college`, `semester`). | `lib/commission.ts` |

## Pricing Logic Verified (`lib/commission.ts`)

Executed unit checks via `tsx`:
- **₹500 Task:** Customer fee `₹25` (5%), Customer total `₹525`, Provider fee `₹25` (5%), Provider payout `₹475`
- **₹1,000 Task:** Customer fee `₹50` (5%), Customer total `₹1,050`, Provider fee `₹50` (5%), Provider payout `₹950`
- **1-Day Ad:** Base `₹100` + GST (18%) `₹18` = `₹118`
- **3-Day Ad:** Base `₹300` + GST (18%) `₹54` = `₹354`
- **7-Day Ad:** Base `₹700` + GST (18%) `₹126` = `₹826`
- **Free Partner Listing:** `₹0` customer total / `₹0` provider fee

## Remaining Non-Blocking Polish Notes

- Secondary sub-panels inside `components/DashboardView.tsx` still contain some legacy `#D4FF00` / `#29292F` utility styling. These do not break functionality or contrast checks on primary surfaces, and can be consolidated to the `#8B5CF6` / `#1C1C26` token set in a future visual polish pass.
- `components/LiveThread.tsx:34` has a pre-existing ESLint warning for using `<img>` on blob object URLs (`@next/next/no-img-element`). Because local `URL.createObjectURL` images are client-side previews, keeping `<img>` avoids extra Next.js image optimizer overhead on the free tier.
- Free-tier constraints were respected: no paid AI models, billing changes, or external SaaS tools were introduced.
