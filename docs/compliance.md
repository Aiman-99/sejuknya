# Compliance audit against the brief

Owner: `sejuk-lead` · Audited Thu 10 Dec 2026 (evening) · Yardstick: [brief.md](brief.md)
Evidence: code (file:line) at the current working tree, plus the **live** demo https://sejuknya.vercel.app (browser + `curl`, read-only; 6 calls to `POST /api/ai/query`). `npx vitest run`: 18 files, **156/156 passed** (matches the README claim).

Status key: **Pass** = met and observed · **Partial** = present but incomplete or not where a reviewer will look · **Missing** = not built · **In progress** = being built now by another agent.

## Summary score

| Status | Count |
|---|---|
| Pass | 94 |
| Partial | 3 |
| Missing | 1 |
| In progress | 1 |
| Pending (hand-in action) | 1 |
| **Total rows** | **100** |

Partial: Workflow Supervisor alerts (C3), 5 branches / 40+ teams realism (A1, minor), live demo data hygiene (S2).
Missing: basic authentication bonus (B3).
In progress: Document Understanding (C4, `sejuk-ai-ops`).
Pending: repo public (S1).

---

## A. Company context, assessment focus, design

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| A1 | Company: aircond install/service/repair, 5 branches, 40+ technician teams | Partial (minor) | `supabase/seed.sql:40-47` 5 branches, 8 technicians | Model supports any number; seed has 8 techs, not 40+. Fine for a demo; README could say "seed is a sample of 8". No action needed |
| A2 | Admin on desktop | Pass | `CreateOrderPage.tsx:108` `md:grid-cols-2`; live `/admin/orders/new` | Desktop-first form, also usable narrow |
| A3 | Technicians on mobile | Pass | live `/tech` at 375×812: "My jobs", job card, big buttons; `UploadList.tsx:103-104` camera capture | 44 px tap targets (decision 2026-12-10 "Polish") |
| A4 | Digitise Order → Assignment → Completion → Manager/Accounts review | Pass | live: order list, technician jobs, review queue `/manager`, dashboard | Whole lifecycle walkable |
| A5 | Focus: real-world business workflow | Pass | state machine `0002_workflow.sql` (`transition_order`), reschedule, payment, review/close | |
| A6 | Focus: systems and data models, not just pages | Pass | `docs/data-model.md`, `status_transitions` table, generated `final_amount`, triggers | Strongest area |
| A7 | Focus: clean, practical UI | Pass | live pages; Tailwind, no UI kit | |
| A8 | Focus: AI integrated into business tools | Pass | `/manager/ask`, overload badge on leaderboard | |
| A9 | Focus: clear explanation of technical decisions | Pass | `docs/decisions.md` (11 entries), README §5 | |
| A10 | Design: no logo; clean, simple, practical internal tool | Pass | live header "Sejuknya" text only | |

## B. Stack, auth, AI integration rules

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| B1 | React · Tailwind · Supabase DB · Supabase Storage · Vercel | Pass | README §3; `job-attachments` bucket in `0003_rls_storage.sql`; live on Vercel | |
| B2 | Simple mock login / role switch (Admin, Technician, Manager) | Pass | `src/app/RoleSwitch.tsx`; live header select: Admin, Manager, Technician · Ali/Bala/… | Per-technician identity, so "assigned technician only" is demonstrable |
| B3 | **Bonus: basic authentication** | **Missing** | No sign-in anywhere in `src/app/`; README §1 row "Basic auth ❌ Not built" | Honest in README. Groundwork exists: `assert_actor()` (`0002_workflow.sql:96`) already rejects a role that differs from a JWT `app_role` claim. See gap G3 |
| B4 | AI provider OpenAI / Claude / Gemini | Pass | Gemini `gemini-3.5-flash-lite`, `src/features/ai/server/provider.ts` | |
| B5 | Node.js / serverless backend | Pass | `api/ai/query.ts` (Vercel, sin1); `api/health.ts` live `{"ok":true,…}` | |
| B6 | Data via Supabase queries / backend functions | Pass | `src/features/ai/server/tools.ts:155-194` → read RPCs | |
| B7 | **AI answers from structured data via controlled queries; no unrestricted DB access** | Pass | 6 whitelisted tools (`tools.ts:155-194`), zod-validated, anon key, row-limited RPCs; live write request refused | Model never writes SQL |

## C. Workflow, states and rules

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| W1 | Step 1 Admin creates order | Pass | `create_order` RPC; live form | |
| W2 | Step 2 Technician receives job | Pass | live `/tech` shows assigned job; WhatsApp to tech on assign (live SJK-2026-000143 "To technician: John") | |
| W3 | Step 3 Technician completes | Pass | `CompletionForm.tsx`, `complete_job` RPC | |
| W4 | Step 4 System sends notification | Pass | `orders_notify` trigger `0005_notifications.sql:181-191` | Deep link, tapped by a person |
| W5 | Step 5 Manager reviews | Pass | live `/manager` "Review queue"; `ActionPanels.tsx:136-159` review + flag note | |
| W6 | Step 6 Dashboard updates metrics | Pass | live dashboard reads the same RPCs; "20 jobs this week" matches AI | |
| W7 | States New → Assigned → In Progress → Job Done → Reviewed → Closed | Pass | enum + `status_transitions`; live status chips | Exactly six |
| W8 | Rule: only Admin assigns | Pass | role check in `transition_order` (SJ002) | |
| W9 | Rule: only the assigned technician marks complete | Pass | actor vs `assigned_technician_id` (SJ003) in `transition_order` and `complete_job` | Trusts the claimed identity (mock auth) — disclosed |
| W10 | Rule: managers review completed jobs | Pass | `job_done → reviewed` manager only | |
| W11 | Rule: key actions traceable | Pass | `order_events` append-only; live timeline on SJK-2026-000143 shows actor + MYT time for each step | |

## D. Module 1 — Admin Portal

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| M1.1 | Order No auto-generated | Pass | `0001_schema.sql:101-118` `next_order_no()` + trigger → `SJK-YYYY-NNNNNN` | Server-side, DB sequence |
| M1.2 | Order No shown after save | Pass | `CreateOrderPage.tsx:77-78` toast + navigate to summary; `OrderSummaryPage.tsx:31`; form subtitle "Order No is generated automatically when you save" (live) | |
| M1.3 | Customer Name | Pass | `CreateOrderPage.tsx:109` | |
| M1.4 | Phone | Pass | `:113` MY-format validation + normalised hint | |
| M1.5 | Address | Pass | `:119` | |
| M1.6 | Problem Description | Pass | `:145` | |
| M1.7 | Service Type (dropdown) | Pass | `:129-133` `<select>`; live: Installation, Cleaning, Repair, Gas refill, Inspection, Dismantle | |
| M1.8 | Quoted Price | Pass | `:136-141` RM input, sen in TS | |
| M1.9 | Assigned Technician | Pass | `:162`; live list filtered by branch with "show all branches" | Optional, can assign later |
| M1.10 | Admin Notes | Pass | `:184` "Shared with the technician" | |
| M1.11 | Responsive form, clean UI | Pass | `md:grid-cols-2` grid, labels, error summary `role="alert"` `:101-104` | |
| M1.12 | Auto ID + DB write | Pass | as M1.1; RPC write only (grants revoked) | |
| M1.13 | Bonus: order summary after submit | Pass | `OrderSummaryPage.tsx` (route `/admin/orders/:no/summary`) | |
| M1.14 | Bonus: WhatsApp notification to technician | Pass | `OrderSummaryPage.tsx:49-51` WhatsAppPanel audience technician; trigger `0005_notifications.sql:219` | Observed live on detail page |

## E. Module 2 — Technician Portal

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| M2.1 | Mobile-first, speed and simplicity | Pass | live 375 px screenshot; one-tap complete records implicit `start` | |
| M2.2 | Order ID (read-only) | Pass | `CompletionForm.tsx:130` (display `<dt>/<dd>`, not editable) | |
| M2.3 | Work Done | Pass | `:143` required | |
| M2.4 | Extra Charges | Pass | `:157` | |
| M2.5 | Upload ≤ 6 photos/video/PDF | Pass | `:199-205` counter `used / MAX_ATTACHMENTS`; `selectFiles` rejects 7th (`technician.test.ts:43`); DB `attachments_limit` trigger (SJ005) | Enforced client and DB |
| M2.6 | Final Amount auto-calculated | Pass | `:171` live total; generated column on `service_reports` | |
| M2.7 | Remarks | Pass | `:184` | |
| M2.8 | Technician Name | Pass | `:134` | |
| M2.9 | Timestamp | Pass | `:138` | |
| M2.10 | Optional Payment Amount | Pass | `:237` | |
| M2.11 | Optional Payment Method | Pass | `:249-266` cash / transfer / card / e-wallet | |
| M2.12 | Optional Receipt Photo | Pass | `:270-271` (not counted in the 6) | Assumption stated in README |
| M2.13 | File upload | Pass | Supabase Storage, progress + retry (`useUploadQueue.ts`) | Seeded files show "File not available" (placeholder paths) — disclosed |
| M2.14 | Writing completion data | Pass | `complete_job` single transaction | |
| M2.15 | Bonus: WhatsApp feedback message to customer | Pass | `0005_notifications.sql:50-59`; live SJK-2026-000143 "To customer" panel | |
| M2.16 | Bonus: notify manager/accounts on completion | Pass | manager message `0005_notifications.sql:79-106`; bell `NotificationBell.tsx` | |
| M2.17 | Sample data shape (Ahmad, Jalan Sejuk Shah Alam, Ali, cleaning) | Pass | `seed.sql:62,76` (Ahmad bin Ismail, "No. 12, Jalan Sejuk 7/3 … Shah Alam") | "Pending" maps to New/Assigned |
| M2.18 | Mock technicians Ali, John, Bala, Yusoff | Pass | `seed.sql:40-43`; live role switch | Plus 4 extra |

## F. Module 3 — WhatsApp trigger

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| M3.1 | Trigger when status = Job Done | Pass | `orders_notify` AFTER UPDATE trigger, `0005_notifications.sql:181` | In DB, survives a UI crash |
| M3.2 | Message = brief template | Pass | `0005_notifications.sql:54-58`; `src/lib/whatsapp.ts:51-52`; live text: "Hi Tay Boon Keat, Job SJK-2026-000143 has been completed by Technician John at 9 Dec 2026, 1:01 PM. Please check and leave feedback. Thank you!" | Wording identical; line breaks added between sentences (cosmetic) |
| M3.3 | WhatsApp deep link with pre-filled message | Pass | `https://wa.me/60…?text=…` `<a>` + copy button (live) | |
| M3.4 | Back-end trigger logic + deep-link integration | Pass | as above; `notifications` log with status pending/sent | |

## G. Bonus — KPI dashboard

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| K1 | Metric: Technician | Pass | `Leaderboard.tsx:37` | |
| K2 | Metric: Jobs Completed | Pass | card + `Leaderboard.tsx:38`; live 20 | |
| K3 | Metric: Total Amount | Pass | card + `:39`; live RM 4,291.50 | |
| K4 | Metric: Postpone / Reschedule | Pass | card + `:40`; live 4 | |
| K5 | UI: cards | Pass | `KpiCards.tsx`; live 5 cards with vs-last-week deltas | |
| K6 | UI: leaderboard | Pass | sortable table, team totals reconcile ("✓ Matches the totals above") | |
| K7 | UI: simple charts | Pass | `Charts.tsx` jobs/day, 6-week trend, by service type, by branch; "Show as table" | |
| K8 | Focus: aggregation, clear visualisation | Pass | SQL RPCs shared with AI; text summaries per chart | |
| K9 | Weekly view (minimum) | Pass | `DashboardPage.tsx:100-112` this week / previous / next week | Mon–Sun MYT |
| K10 | Bonus: additional views | Pass | last week, this month, last 4 weeks, branch filter, 6-week trend | |

## H. AI module — Operations Query Window

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| AI1 | "What jobs did technician Ali complete last week?" | Pass | live: "Last week = 30 Nov – 6 Dec 2026 · Technician Ali completed 3 jobs last week: SJK-2026-000127 – Gas refill, …000125 – Repair, …000122 – Cleaning" (tool `list_jobs`, 3.5 s) | Same shape as the brief's example |
| AI2 | "Which technician completed the most jobs this week?" | Pass | live: "Bala … 9 completed jobs totalling RM 1,340.00" (`technician_leaderboard`, 2.8 s) | Matches dashboard |
| AI3 | "How many jobs were completed today?" | Pass | live: "4 jobs … RM 631.50" (`count_jobs`, 5.3 s) | |
| AI4 | Flow: question → interpret → DB retrieve → AI formats | Pass | `handler.ts`; response carries `toolCalls`, `range`, `latencyMs`; "How I got this" panel | |
| AI5 | Output format like the brief's example | Pass | AI1 output | |
| AI6 | Focus: AI–data integration | Pass | B6/B7 | |
| AI7 | Focus: relevant retrieval | Pass | one correct tool per question (above) | |
| AI8 | Focus: clear responses | Pass | date range headline, order numbers cited | |
| AI9 | Focus: handling limitations | Pass | live "delete all orders … via SQL" and "weather in Shah Alam" both refused with example questions (`refused: true`); busy/429 fallback | |

## I. Optional advanced AI

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| C1 | Operational Insight: "Which technician might be overloaded this week?" | Pass | live: "Bala … 9 jobs, 3.6x the team average of 2.5 … 3 open jobs" (`workload_stats`); leaderboard badge "Above 1.5× team avg" | Same rule in SQL and UI |
| C2 | Workflow Supervisor: rules exist (final ≫ quoted, done without photos) | Pass | `0005_notifications.sql:79-106`; `src/lib/whatsapp.ts:97-104` | Rule-based |
| C3 | **Workflow Supervisor: flags shown as alerts in the app** | **Partial** | Live SJK-2026-000143 (RM 150 → RM 800): the reason appears **only inside the manager WhatsApp text** ("Flags: - Final amount is more than 1.5x the quoted price"). The review queue (`OrderListPage.tsx:168`) only shows the *manager's own* `review_flagged`; the order detail header shows nothing. The bell shows a generic "Flagged" pill by regex on the message text (`NotificationBell.tsx:169`), without the reason | No 15-min "too fast" rule, no AI explanation. Gap G1 — cheap: `OrderListRow` already has `quoted_price`, `final_amount`, `photo_count`, `duration_minutes` (`src/types/domain.ts:200-213`) |
| C4 | Document Understanding (extract name, service type, details, amount, date) | In progress | `api/ai/extract.ts`, `src/features/ai/server/extract.ts`, `src/features/ai/extractContract.ts` untracked in the tree; not on live (no upload area on live `/admin/orders/new`) | `sejuk-ai-ops` building now. README §1 still says "❌ Not built" — must be updated when it lands (G2) |

## J. Submission and README

| # | Requirement | Status | Evidence | Notes |
|---|---|---|---|---|
| S1 | GitHub repo link | Pending | repo private until Sunday | User step U6: make public, check incognito |
| S2 | Live demo link | Partial | 200 OK, `/api/health` ok, all routes load | Live has test rows "TEST – UI smoke" (SJK-2026-000162) and "TEST – Admin smoke" (…161) in the review queue and in this week's numbers. Re-run `setup.sql` Sun AM (plan T20) |
| S3 | Short note | Pass | draft in `docs/plan.md` §5 | Update for what actually shipped |
| S4 | README: what you built | Pass | README intro + §1 | |
| S5 | README: tech stack | Pass | §3 | |
| S6 | README: architecture decisions | Pass | §4, §5, links to decisions.md | |
| S7 | README: challenges / assumptions | Pass | §7 | |
| S8 | README: how AI was integrated | Pass | §6 sequence diagram, guardrails | |
| S9 | README: limitations | Pass | §7 (mock auth, read-all RLS, seeded files, Supabase pause) | |
| S10 | README: types of AI queries supported | Pass | §6 table (10 types + ranges) | |
| S11 | README: limitations of the AI implementation | Pass | §6 "AI limitations" | |
| S12 | Optional self-assessment (easiest, hardest, production improvements, AI tools) | Pass | §8, §9, §10 | |
| S13 | README claims match reality | Pass | 156 tests verified; Supervisor marked Partial, Doc Understanding and auth marked not built; eval answers reproduced live | Will become inaccurate once C4 / G1 / G3 ship — re-check |

---

## Gap list (prioritised)

| # | Gap | Fix | Effort | Owner | Before Sat 22:00 freeze? |
|---|---|---|---|---|---|
| G1 | Supervisor flags not shown as alerts (C3) | Pure front-end, no migration: a shared `supervisorFlags(row)` (reuse `managerFlags` in `src/lib/whatsapp.ts`, add `duration_minutes < 15`) → red "Over quote ×5.3" / "No photos" / "Done in 9 min" chips in the review queue and an alert banner on the order detail (manager + admin). Optional stretch: "Explain" button calling the AI for one sentence, flags still work if AI fails | 1.5–2 h (+1.5 h for AI explanation) | `sejuk-admin-portal` (UI) with `sejuk-ai-ops` (rule fn, optional explanation); `sejuk-qa` review | **Yes — top priority.** Cheapest visible bonus; seed already has the 3 cases (John over-quote, Yusoff no photos) |
| G2 | Document Understanding in progress (C4) | Finish, QA on live, then update README §1 row, AI limitations and supported types, add a decisions.md entry | remaining per ai-ops + 30 min docs | `sejuk-ai-ops` → `sejuk-qa` → `sejuk-docs` | **Yes**, but timebox: if not green on live by Sat 18:00, hide the upload area and keep README "not built" |
| G3 | Basic authentication bonus missing (B3) | Additive, low-risk version: Supabase email/password for 3 demo accounts (admin / manager / ali) with `app_role` + technician id in `app_metadata`; a "Sign in" link next to the role switch; when signed in the role switch locks to the JWT role and `assert_actor` already enforces it. Keep the mock switch so reviewers are not blocked. User must create the accounts in the Supabase dashboard | 3–4 h incl. QA | `sejuk-architect` (claims, `assert_actor` check) + `sejuk-admin-portal` (sign-in UI) | **Only if G1 and G2 are done by Sat ~16:00.** Risk: touching every RPC call path the day before freeze. If skipped, the README's honest explanation already earns credit |
| G4 | Test rows on live demo (S2) | Re-run `supabase/setup.sql` Sun ~08:45; avoid creating TEST orders on prod after that | 10 min | user + `sejuk-qa` smoke test | After freeze (Sun AM, already in plan T20) |
| G5 | README drift after G1–G3 | Update §1 statuses, §2 walkthrough step for alerts/extraction, §6 query types/limitations, §7 limitations; optionally 3–4 screenshots | 45 min | `sejuk-docs`, checked by `sejuk-lead` | Sat evening / Sun AM (docs allowed after freeze) |
| G6 | Template line breaks vs one-line brief text (M3.2) | None; wording is identical. Mention in a README footnote if desired | 0 | — | No |
| G7 | Seed has 8 technicians vs "40+ teams" (A1) | None; say "seed is a sample" in README assumptions | 5 min | `sejuk-docs` | Optional |

**Recommended order before the freeze:** G1 → G2 (finish + QA) → G3 only if ahead of schedule. Then G5 and G4 per plan.
