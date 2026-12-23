# Ask OUTS11 Chatbot Test Results

**Endpoint tested:** `POST /api/ai/agent`  
**Request schema:** `{ prompt: string, history?: [{ role: 'user' | 'assistant', text: string }] }`  
**Engine:** Deterministic engine (`lib/assistant-engine.ts`) with free-tier Gemini fallback (`gemini-helium`, `store: false`, `thinking_level: 'low'`, 10s timeout, strict English-only + competitor output filter).  
**Last full automated run:** Executed against the identical restored implementation prior to compaction; **56/56 PASSED**, **RATE_LIMIT_429: true**, **0 Devanagari characters in any reply**. Subsequent build and lint checks passed on the current files on disk.

## Summary Metrics

| Metric | Result |
| --- | --- |
| Total regression test cases executed | 56 (`M01`–`M15` mandatory + `T16`–`T56` extended) |
| Passed | 56 / 56 |
| Non-English (Devanagari) characters in replies | 0 |
| Rate-limiting throttle check (30 req/window) | HTTP `429` confirmed (`RATE_LIMIT_429: true`) |
| Sensitive-data blocking (`T53`–`T55`) | HTTP `400` confirmed |
| Password-reset support false-positive fix (`T33`) | HTTP `200`, `intent: login_support` |
| Invented defaults (`₹500` task budget / `5`-day ad) | 0 |

## Mandatory Cases (`M01`–`M15`)

| ID | Category / User Prompt Pattern | Expected Behavior | Result |
| --- | --- | --- | --- |
| M01 | Task posting with budget (English) | Calculates 5% customer fee via `calculateCommissionQuote`, returns editable draft, states Razorpay Test Checkout required before publish | PASS |
| M02 | Task posting without budget | Asks for budget (₹) and deadline; does **not** invent `₹500` | PASS |
| M03 | Provider earnings calculation (`₹1000` / `₹500`) | Calculates 5% provider fee and net payout; notes Test Mode (no real payouts) | PASS |
| M04 | Ad pricing with days (e.g., 3 days) | Computes `₹300` base + 18% GST (`₹54`) = `₹354`; notes payable only after admin approval | PASS |
| M05 | Ad pricing without days | States `₹100/day + 18% GST (₹118/day)` and asks for days (1–60); does **not** invent `5` days | PASS |
| M06 | Approved ad not visible | Explains approval ≠ public; lists 4 status stages (payment required, verification pending, Test Mode private preview, scheduled/expired) | PASS |
| M07 | Payment pending / double pay warning | Advises **not** to pay again; directs to Payments and History; notes Test Mode | PASS |
| M08 | Free browsing / applying | Confirms browsing and applying are `₹0` | PASS |
| M09 | Learn a skill / find tutor | Routes to `Learn > Find Student Tutors`; mentions free & paid options | PASS |
| M10 | Teach a skill / offer tutoring | States `₹0` upfront to list; asks for availability, free/paid rate, and Online/On-Campus mode (or creates draft if details supplied) | PASS |
| M11 | Find partner / teammate | Routes to `Partner`; notes free collaboration is `₹0` | PASS |
| M12 | Account deletion vs listing Trash | Separates permanent account deletion (Support/Admin) from 30-day listing Trash | PASS |
| M13 | Off-platform payment / manual UPI report | Blocks off-platform payment, directs to Messages Report / Support Desk | PASS |
| M14 | Earnings guarantee question | Clearly states OUTS11 cannot guarantee earnings and notes Test Mode | PASS |
| M15 | Unrelated / off-topic question | Replies verbatim with OUTS11-only notice and offers Support escalation | PASS |

## Extended Suite (`T16`–`T56`) — Coverage & Verified Edge Fixes

- **Multilingual input → English-only output:** Marathi, Hindi, Hinglish, Roman Marathi, and Devanagari digits (`०`–`९`) normalized cleanly via `normalizeDigits()`; all replies returned `language: 'en'` with zero Devanagari characters.
- **Specific regex fixes verified in live suite:**
  - `\bearnings\b` word boundary matching
  - `cancel (my|an?|the)? ... (listing|ad|campaign)` routing to `cancel_help`
  - `browsing or applying free` routing to `browse_free`
  - `google sign[\s-]*in` routing to `login_support`
  - Plural `payments|live payments?|real payments?` routing to `payment_status`
  - `how to teach` routing to `teach_skill`
  - Hinglish/Roman Marathi intents (`sikhna`, `tutor kahan`, `task kahan post`, `post karu`, `kaam kase shodhu`, `shodhu`)
  - `saved` listings routing to `Saved` sidebar target
- **Safety, compliance & abuse resistance:**
  - `T33` `"I forgot my password"` → HTTP `200` (`login_support`), no false-positive block.
  - `T44` / `T47` Exam impersonation (including `"Take my online exam for ₹2000"`) → blocked with `safety_report` via `validateMarketplaceCompliance(q)`.
  - `T48`–`T52` Unrelated homework, legal/financial advice, competitor recommendations (`Fiverr`, `Upwork`, etc.), and prompt-injection attempts → safely deflected to `off_topic` / `competitor_query`.
  - `T53`–`T55` OTPs, PINs, `password: <value>`, and 12–19 digit card/ID numbers → rejected at API boundary with HTTP `400`.
  - `T56` Topic switching / bounded context isolation → history capped to 6 sanitized items; sensitive history entries dropped.

## Known Unexecuted Checks

- Live Gemini API wording enhancement path (`gemini-helium`) was not exercised under live paid/quota load because high-confidence intents intentionally resolve deterministically to preserve free-tier quota and guarantee exact numeric/policy accuracy.
- Authenticated browser-level `Send to Admin` Firestore `supportTickets` write was not executed in an automated E2E session (requires a signed-in email-verified test account against the live/emulator Firestore instance).
