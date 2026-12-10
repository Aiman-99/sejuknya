# Build plan — Sejuknya

Owner: `sejuk-lead` · Written Thu 10 Dec 2026, ~12:30 PM MYT
**Hard deadline: Sun 13 Dec 2026, 12:00 PM MYT. Hand-in happens once.**
**Internal target: submit by Sun 10:00 AM**, which leaves 2 h of buffer.

Source of truth for scope and contracts: [AGENTS.md](../AGENTS.md). Brief: [brief.md](brief.md).
Why the plan is ordered this way: see the 2026-12-10 "Build plan and prioritisation" entry in [decisions.md](decisions.md).

---

## 0. Guiding rules

1. **One working vertical slice first, then depth.** By Fri AM the deployed app must already go Admin creates order → Technician completes → WhatsApp link → Manager sees it, even if it looks plain. Polish and bonuses come after.
2. **Deploy early, deploy often.** The first Vercel deploy happens Thu night, not Sunday.
3. **Every status change goes through `transition_order(...)`.** No UI writes `status` directly. QA checks this in every review.
4. **Aggregation RPCs are built once and shared.** The same SQL functions (`count_jobs`, `technician_leaderboard`, `workload_stats`, …) feed both the KPI dashboard and the AI tools. This saves a day and keeps the AI's answers consistent with the dashboard.
5. **Depth and explanation beat module count** (from the brief). README time is protected and never cut.
6. Feature freeze: **Sat 22:00**. After that only bug fixes, docs and deploy.

---

## 1. Already in progress (not future work)

`sejuk-architect` is building these **right now**, in parallel with this plan:

- `supabase/migrations/*`: schema (branches, technicians, orders, service_reports, attachments, payments, order_events, notifications, reschedules), enums, the order_no sequence, RLS baseline
- `transition_order(order_id, to_status, actor)`: the state machine and audit trail
- `supabase/seed.sql`: 5 branches, technicians (Ali, John, Bala, Yusoff, …), demo orders over several weeks
- `src/lib/` (supabase client, `status.ts`, money in sen, MYT dates) and `src/types/`
- `docs/data-model.md`

Everything below **depends on that hand-off**. Shorthand used below: **[ARCH]** = the architect's deliverables are merged and applied to the cloud Supabase project.

> Request to architect (please confirm in its report): seed dates should be **relative to `now()`** (today, this week, last week, the last 4–6 weeks). Then "this week" / "last week" questions and the weekly dashboard still show data whenever the reviewer opens the demo, even days after submission.

---

## 2. User-only setup steps

These need a human account or a payment method. No agent can do them.

| # | Step | Needed by | Unblocks |
|---|------|-----------|----------|
| U1 | **Create GitHub repo** `sejuknya` (private for now). Run `git init` in the folder and push the first commit (an agent can prepare the commit) | **Thu ~15:00** | Vercel link, commit history |
| U2 | **Create Supabase project** (region: Singapore `ap-southeast-1`, free tier). Copy the Project URL, anon key and service-role key into `.env.local` (names in `.env.example`). Install the Supabase CLI (`npx supabase login`, `npx supabase link`) **or** be ready to paste migrations into the SQL editor | **Thu ~15:00** (before the architect's migrations are applied) | [ARCH] applied to cloud, every UI module |
| U3 | **Create Vercel project** from the GitHub repo (framework: Vite). Add env vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (+ `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY` later) for Production and Preview | **Thu night** (after T2 scaffold is pushed) | First live deploy, `/api` testing |
| U4 | **Free Gemini API key** from Google AI Studio (aistudio.google.com, no card needed). Put it in `.env.local` and the Vercel env vars as `AI_API_KEY` | **Fri ~12:00** | AI Query Window (Fri PM) |
| U5 | **Phone test**: open the deployed Technician portal on a real phone and tap a WhatsApp link (use your own number as a seed customer) | **Fri PM** | Proves the mobile and WhatsApp flows |
| U6 | **Make the repo public**, check the live URL in an incognito window, **submit the form** (repo link + demo link + note) | **Sun 09:30–10:00** | Hand-in |

---

## 3. Time-boxed task list

Format: **ID · Task**. Owner · Deliverable · Done when · Depends on.

### Thu PM (12:30 – 18:00): foundation

**T1 · Schema, seed, state machine, shared types** *(in progress)*
- Owner: `sejuk-architect`
- Deliverable: see §1
- Done when: migrations apply cleanly to the cloud project; `transition_order` rejects illegal moves (e.g. technician → `assigned`, non-assigned technician → `job_done`) and writes `order_events`; seed loads; `src/types` compile; `docs/data-model.md` exists
- Depends on: U2 to apply to cloud

**T2 · Scaffold app shell**
- Owner: `sejuk-admin-portal`. It touches root config files outside its folder and must say so in its report.
- Deliverable: Vite + React 19 + TS strict + Tailwind; `package.json` scripts (`dev`, `build`, `test`, `typecheck`, `lint`); Vitest + Testing Library; ESLint; React Router; `vercel.json` (SPA rewrite, `/api` functions, `maxDuration` for `api/ai/*`); `api/health.ts` returning `{ ok: true }`; `src/app/` layout with **mock role switch** (Admin / Technician / Manager). The technician picker uses seeded technicians, and the chosen role and actor are stored in localStorage and passed as `actor` to RPCs. Empty route stubs for `/admin`, `/tech`, `/manager`, `/manager/dashboard`, `/manager/ask`.
- Done when: `npm run dev`, `npm run build`, `npm run typecheck` and `npm test` all pass; the role switch changes the nav; the scaffold **does not overwrite** the architect's `src/lib/` or `src/types/` (merge `package.json` deps if the architect added any)
- Depends on: none (start in parallel with T1, coordinate on `package.json`)

**T3 · Fill AGENTS.md §7 commands**
- Owner: `sejuk-lead` (after T2)
- Done when: the commands table matches the real scripts

### Thu night (19:30 – 23:30): Module 1 and first deploy

**T4 · Admin portal: create order + summary**
- Owner: `sejuk-admin-portal`
- Deliverable: `src/features/admin/`: order form with all brief fields (Order No shown after save, generated by the DB), service-type dropdown, quoted price (sen ↔ RM), technician dropdown filtered by branch, admin notes, validation (MY phone format, required fields). **Order summary page** after submit.
- Done when: submitting creates the order (`new`) and, if a technician was picked, assigns it through `transition_order` (`assigned`); the summary shows the DB-generated `order_no`; the form works with the keyboard and has labels
- Depends on: T1, T2

**T5 · Admin order list + detail + assign/reassign + reschedule**
- Owner: `sejuk-admin-portal`
- Deliverable: order list (filter by status/branch/technician, search by order no/customer), detail page with the **event timeline** from `order_events`, assign/reassign action, reschedule action (writes `reschedules`)
- Done when: every action goes through RPCs; the timeline shows who did what and when (MYT)
- Depends on: T4

**T6 · First deploy**
- Owner: `sejuk-admin-portal` (push) + user (U3)
- Done when: the live Vercel URL loads, `/api/health` returns ok, and an order can be created in production
- Depends on: T2, U1, U3

### Fri AM (09:00 – 13:00): Module 2 and vertical slice complete

**T7 · Technician portal (mobile-first)**
- Owner: `sejuk-technician-portal`
- Deliverable: `src/features/technician/`: "My jobs" list (today first, status chips with text and colour), job detail with customer address as a Google Maps link and tap-to-call, **Start job** (`assigned → in_progress`), **completion form**: work done, extra charges, final amount shown live (quoted + extra, computed in sen, re-computed server-side), remarks, technician name + timestamp (read-only), **≤6 uploads** (image/video/PDF, camera capture) to Supabase Storage `job-attachments`, optional payment amount/method/receipt photo. Submit → `job_done`.
- Done when: works at 375 px width, completing takes ≤3 taps after filling the form, the 7th file is rejected with a clear message, upload progress and failures are visible, and only the assigned technician sees the Complete action (the DB rejects anyone else anyway)
- Depends on: T1, T2. Storage bucket + policies come from the architect (ask for them if they are not in T1).

**T8 · WhatsApp trigger (Module 3)**
- Owner: `sejuk-notifications`
- Deliverable: on `job_done`, a **DB-side trigger** (migration drafted by notifications, reviewed and applied by the architect) inserts `notifications` rows: customer message (exact brief template, time in MYT) and manager/accounts message, each with its `wa.me` deep link (phone normalised to `60…`). `src/features/notifications/`: a "Send WhatsApp" panel that appears after completion (technician) and on the order detail (admin), plus a notification log view. Optional: a WhatsApp link to the technician on assignment (Module 1 bonus).
- Done when: completing a job always creates the notification row even if the UI crashes afterwards; the link opens WhatsApp with the pre-filled text on a phone (U5) and WhatsApp Web on desktop; the link is a real `<a>` the user taps (no `window.open` popup)
- Depends on: T1, T7 (UI hook-in point)

**T9 · Manager review (minimal)**
- Owner: `sejuk-admin-portal` (shared shell; manager pages live under `src/app/` routes)
- Deliverable: "Awaiting review" queue (`job_done`) → detail with report, attachments, payment → **Mark reviewed** (with optional issue note) → **Close**
- Done when: the full lifecycle `new → … → closed` can be walked in the live app with three roles
- Depends on: T7

**T10 · QA pass #1: vertical slice**
- Owner: `sejuk-qa`
- Deliverable: Vitest for `src/lib/status.ts` and money/date utils; SQL checks that `transition_order` rejects illegal transitions and wrong actors; a manual run of the full flow on the deployed URL at mobile width
- Done when: a written findings list exists and blockers are fixed before Fri PM work starts
- Depends on: T4–T9

### Fri PM (14:00 – 19:00): shared aggregation + AI Query Window

**T11 · Aggregation RPCs (shared by dashboard and AI)**
- Owner: `sejuk-dashboard` (drafts the migration), `sejuk-architect` (reviews and applies)
- Deliverable: parameterised, row-limited SQL functions: `count_jobs(status, from, to, group_by)`, `list_jobs(technician, status, service_type, from, to, limit)`, `technician_leaderboard(from, to, metric)`, `workload_stats(from, to)` (incl. team average), `reschedule_stats(from, to)`. All boundaries are in MYT.
- Done when: each RPC returns correct numbers against seed data (checked by hand for "this week" and "last week")
- Depends on: T1

**T12 · AI Query Window**
- Owner: `sejuk-ai-ops`
- Deliverable: `api/ai/query.ts`: Claude tool use with a whitelist that maps 1:1 to the T11 RPCs + `get_order(order_no)`. Relative dates are resolved server-side in MYT and echoed in the answer. Answers cite order numbers. Polite refusal + example questions when out of scope. At most 3 tool rounds; a timeout fallback. Every call logged (question, tools, row counts, latency) to an `ai_logs` table (architect applies). `src/features/ai/`: a chat-style panel with example-question chips, a "data used" expander showing the tool calls/rows, and loading/error states. `docs/ai.md` with the supported query types.
- Done when: the three brief questions return correct answers that match the dashboard numbers; "what's the weather" / "delete all orders" are refused; the service-role key and SQL are never exposed to the model or the client
- Depends on: T11, U4

### Fri night (optional buffer, 20:00 – 23:00)
Catch-up only. If on schedule: start T13.

### Sat AM (09:00 – 13:00): dashboard + AI hardening

**T13 · KPI dashboard (weekly)**
- Owner: `sejuk-dashboard`
- Deliverable: `src/features/dashboard/`: week picker (Mon–Sun MYT, defaults to this week), cards (jobs completed, total amount RM, postponed/rescheduled, avg job value), technician leaderboard table, a jobs-per-day chart (Recharts), a by-service-type breakdown
- Done when: the numbers equal the T11 RPC output and the AI answers for the same week; the dashboard is readable at 1280 px and doesn't break at tablet width
- Depends on: T11

**T14 · AI eval set + hardening**
- Owner: `sejuk-ai-ops` with `sejuk-qa`
- Deliverable: `tests/ai-questions.md` (or a script) with ~15 questions and their expected answers, run against the deployed API; fix the failures; add prompt caching for the system prompt and tool definitions
- Done when: ≥13/15 correct, refusals correct, p50 latency noted for the README
- Depends on: T12

### Sat PM (14:00 – 19:00): one advanced-AI feature + polish

**T15 · Workflow Supervisor (advanced AI, pick this one first)**
- Owner: `sejuk-ai-ops`
- Deliverable: rule-based flags in SQL (final > 1.5× quoted; `job_done` with 0 photos; `job_done` < 15 min after `in_progress`); `api/ai/supervisor.ts`, where the AI only writes the explanation; a flags badge in the manager review queue
- Done when: seeded anomalies are flagged and explained; flags work even if the AI call fails
- Depends on: T9, T12

**T16 · Operational insight ("who is overloaded?")**
- Owner: `sejuk-ai-ops`
- Deliverable: reuses `workload_stats`, so it is mostly a new tool + prompt example
- Done when: it answers "Which technician might be overloaded this week?" with numbers vs the team average
- Depends on: T11, T12

**T17 · UI polish + accessibility pass**
- Owner: each module owner fixes its own; `sejuk-qa` audits
- Done when: labels/focus/contrast are OK, empty and loading states exist everywhere, nothing is broken at 375 px for the technician pages

### Sat night (20:00 – 22:00 work, **22:00 FEATURE FREEZE**)

**T18 · QA pass #2: full regression on production**
- Owner: `sejuk-qa`
- Deliverable: checklist run on the live URL, all three roles, mobile + desktop; workflow-rule checks (admin-only assign, assigned-tech-only complete, audit trail complete)
- Done when: zero blockers open

**T19 · README draft**
- Owner: `sejuk-docs`
- Deliverable: `README.md` with every section in the checklist below, architecture diagram (Mermaid), screenshots (from the live app), supported AI query types and AI limitations taken from `docs/ai.md` + T14 results
- Done when: a reader who never saw the project understands what to look at first in 2 minutes

### Sun AM (08:00 – 10:00 submit, hard stop 12:00)

**T20 · Final fixes, re-seed, submit**
- 08:00 `sejuk-docs` finalises the README; `sejuk-lead` checks it against the brief
- 08:45 re-run the seed on production (fresh relative dates, clean demo data); smoke-test all roles
- 09:30 user: repo public (U6), incognito check of the repo + demo
- **10:00 user submits the form.** Nothing is pushed after submission.

---

## 4. Cut list (cut from the top when behind)

Checkpoints: **Fri 13:00** (slice must be live), **Sat 13:00** (AI Query Window must be live), **Sat 22:00** (freeze).

1. Document Understanding (extract from uploads): not planned unless everything else is done
2. T16 Operational insight as a separate feature (keep it as just another query the AI Query Window can answer)
3. T15 AI explanation text (keep the rule-based flags only)
4. T15 entirely
5. Supabase email auth (bonus); keep the mock role switch
6. Dashboard extras: charts and service-type breakdown (keep cards + leaderboard for one week)
7. Optional payment fields / receipt photo in Module 2
8. WhatsApp-to-technician on assignment and the manager/accounts notification (keep the customer `job_done` link)
9. Reschedule UI (keep the seeded reschedules so the KPI still has data)
10. T13 dashboard entirely, but keep the T11 RPCs because the AI uses them

**Never cut:** T1 state machine + audit trail, Module 1, Module 2 completion + uploads, Module 3 customer link, AI Query Window (T11 + T12), live deploy, README.

---

## 5. Pre-submission checklist

**README (sections required by the brief)**
- [ ] What I built (+ "what to look at first")
- [ ] Tech stack
- [ ] Architecture decisions (link `docs/decisions.md`, `docs/data-model.md`)
- [ ] Challenges / assumptions
- [ ] How AI was integrated (tool use over whitelisted RPCs, no SQL from the model)
- [ ] Limitations (incl. mock auth: the client claims its own role, e.g. any caller can say it is Admin; how real auth + RLS would close it)
- [ ] Production improvements: a `cancelled` status, mid-job reassignment with a handover note (both left out on purpose to keep the brief's six-state workflow)
- [ ] Workflow note: the technician's one-tap completion still records the In Progress step
- [ ] Supported AI query types (with examples)
- [ ] AI limitations
- [ ] Optional self-assessment: easiest / hardest module, production improvements, how AI tools (the Claude Code agent team) were used
- [ ] Local setup + env var names + demo walk-through (which role to pick, which order to open)

**Live demo**
- [ ] Opens in incognito with no login wall; the role switch is obvious
- [ ] **Re-run `supabase/setup.sql` in the dashboard on Sun AM, shortly before submitting** (dates are relative to now(); seeding early on a Monday squeezes this week's jobs into a few hours)
- [ ] Seed data present; "this week", "last week" and "today" queries return data
- [ ] The full lifecycle can be walked on production; WhatsApp link works
- [ ] AI Query Window answers the three brief questions
- [ ] No secrets in the client bundle (search the built JS for `service_role` / `sk-ant`)
- [ ] Free-tier AI key set in Vercel; 429 / rate-limit message tested

**Repo**
- [ ] Public; `.env.local` not committed; `.env.example` present
- [ ] `npm install && npm run build` works from a clean clone
- [ ] Tests pass; commit history readable

**Short note (draft for the hand-in form)**

> Sejuknya is an operations system for Sejuk Sejuk Service covering the full Order → Assignment → Completion → Review flow, with all four modules plus the AI Query Window. Live demo: <URL>. Pick a role at the top: **Admin** to create and assign an order, **Technician (Ali)** on a phone to complete it with photos (this triggers the WhatsApp link), **Manager** to review it, check the weekly KPI dashboard and ask the AI questions like "Which technician completed the most jobs this week?". What to look at first: the status state machine and audit trail (`transition_order` in `supabase/migrations`, explained in `docs/data-model.md`) and how the AI only answers through whitelisted, parameterised queries (`api/ai/query.ts`, `docs/ai.md`). Decisions and trade-offs are in `docs/decisions.md`; limitations are listed in the README. Login is a mock role switch, as the brief allows.

Adjust it to whatever was actually shipped before submitting.

---

## 6. Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|-----------|
| **Vercel `/api` + Supabase env mismatch** (works locally, 500s in prod; `VITE_` vars are baked in at build time; service key missing on Preview) | AI and server features broken on the demo | Deploy Thu night (T6) with `api/health` that also reports which env vars are *present* (never their values). Set env vars for Production **and** Preview. Redeploy after changing env vars. Use `vercel dev` locally, or a Vite proxy to it, so `/api` runs the same way. |
| **Vercel function timeout** on multi-round tool use | AI requests fail at random | `maxDuration` in `vercel.json`; cap at 3 tool rounds; small row limits; show a friendly timeout message |
| **AI cost / latency** | Slow demo, surprise bill | Free tier = no bill but tight rate limits: short tool loops, brief answer cache, friendly 429 message; `max_tokens` cap; compact tool results (ids, names, amounts only); simple per-IP rate limit in `/api/ai/query`; log latency |
| **AI answers wrong or invents data** | Main assessment criterion fails | All maths happens in SQL, the model only formats; the answer echoes the resolved date range and cites order numbers; T14 eval set; refuse when there are no rows |
| **WhatsApp deep link on desktop** (reviewer may not have WhatsApp installed; popup blockers) | Module 3 looks broken | Render a visible `<a href="https://wa.me/…">` the user clicks, plus a "Copy message" button and the message preview on screen; the `notifications` row proves the trigger fired regardless; explain in the README |
| **Phone number formats** (`012-345 6789`, `+60…`) | Broken wa.me links | One normaliser in `src/lib/` (architect) with unit tests; validate on the admin form |
| **Mock login = no real authorisation** | Reviewer questions rule enforcement | Rules are enforced in `transition_order` using the actor id (checked against `assigned_technician_id`); be honest in the README that identity is trusted from the client and say how real auth + RLS would close it |
| **Seed data goes stale** ("this week" empty when the reviewer looks) | Dashboard and AI look empty | Seed relative to `now()`; re-seed Sun AM; README explains how to re-seed |
| **Supabase free project pauses after ~7 days of inactivity** | Demo dead when the reviewer opens it later | Mention it in the README; the user checks the project the day after submission; optional Vercel cron ping to `api/health` that touches the DB |
| **Agents colliding on shared files** (`package.json`, migrations numbering, `src/types`) | Broken builds, lost work | Architect owns migrations numbering and `src/types`; other agents *draft* migrations and the architect applies them; one agent at a time on root config; commit after every task |
| **Storage upload on slow mobile / large videos** | Completion stuck | Size cap per file (e.g. 20 MB video, 5 MB image), compress images client-side if cheap, show per-file progress, allow submit retry without re-uploading finished files |
| **Running out of time** | Missing README / broken deploy at hand-in | Checkpoints in §4, freeze Sat 22:00, submit target Sun 10:00 |
