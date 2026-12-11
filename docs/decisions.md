# Decisions log

One entry per non-trivial decision. Newest at the bottom.

## 2026-12-10 — Project setup and agent team
- **Context:** Technical assessment for Sejuk Sejuk Service; brief in docs/brief.md.
- **Decision:** Use the brief's preferred stack (React + Tailwind + Supabase + Vercel) and Claude for AI. Work is split across nine Claude Code subagents defined in `.claude/agents/`, coordinated through AGENTS.md.
- **Alternatives:** One general agent; a different backend (Express + Postgres).
- **Consequences:** Clear ownership per module; shared contracts (schema, status enum, types) go through sejuk-architect.

## 2026-12-10 — Build plan and prioritisation
- **Context:** About 2.9 days to a single hand-in (Sun 13 Dec, 12:00 PM MYT), one developer directing nine agents. The brief rewards depth, data-model thinking, real AI-on-data and clear explanation more than module count. The schema, seed and state machine are already being built by sejuk-architect.
- **Decision:** Follow [docs/plan.md](plan.md). First get a thin end-to-end slice live (Module 1 → 2 → 3 → manager review) on Vercel by Fri 13:00, then build the AI Query Window. Build the aggregation SQL functions once (`count_jobs`, `list_jobs`, `technician_leaderboard`, `workload_stats`) and use them for both the KPI dashboard and the AI tools. sejuk-admin-portal owns scaffolding and the app shell, including the minimal manager review screens. Only one advanced-AI feature (Workflow Supervisor, rule-based flags first) is planned. Features freeze Sat 22:00 and the target submit time is Sun 10:00. Seed data uses dates relative to `now()`.
- **Alternatives:** Build module by module to full polish before deploying (risks a broken deploy late in the schedule). Write separate queries for the dashboard and the AI (twice the work, and the numbers could disagree). Attempt all three advanced-AI features (spreads effort too thin).
- **Consequences:** The demo is deployable from Thu night and we always have something to submit. The dashboard and AI numbers match by construction. Document extraction and overload insight are in the cut list or folded into the query window. Agents other than the architect draft migrations and the architect reviews and applies them, which creates a small bottleneck on sejuk-architect.

## 2026-12-10 — User answers: SQL loading, AI provider, seed dates, repo visibility
- **Context:** Open questions from the build plan.
- **Decision:** (1) Load the schema by pasting `supabase/setup.sql` into the Supabase dashboard SQL editor; no CLI. (2) Use **free-tier AI models only**: Google Gemini API free tier as primary, Groq free tier as fallback, behind a provider adapter. (3) Seed dates are relative to `now()`. (4) The repo stays private until submission on Sunday.
- **Alternatives:** Supabase CLI migrations; paid Claude/OpenAI API.
- **Consequences:** No AI cost, but rate limits; the UI must handle 429 gracefully. Free-tier prompts may be used by the provider, which is acceptable because all data is fictional (state this in the README). The brief allows "OpenAI / Claude / Gemini / equivalent".

## 2026-12-10 — Workflow follows the brief exactly
- **Context:** The architect asked whether to add a `cancelled` status and whether a job can be reassigned after the technician starts it. The brief covers neither. Its six states are given as fixed, and only the rules are labelled "Example rules".
- **Decision:** (1) Keep exactly the brief's six states: New → Assigned → In Progress → Job Done → Reviewed → Closed. No `cancelled`. (2) Only Admin may reassign, and only while the order is `assigned` (before work starts). (3) The one-tap "complete" shortcut for technicians still passes through `in_progress` and records that step in `order_events`, so no state is skipped.
- **Alternatives:** Add `cancelled` (realistic, but outside the brief); allow reassignment while `in_progress` (a half-done job would change hands with no handover record).
- **Consequences:** The assessors see their own workflow. The README lists cancellation and mid-job handover as production improvements and states that mock login trusts the role the client claims.

## 2026-12-10 — Data-model decisions from sejuk-architect (merged from docs/data-model.md)
1. **State machine = `status_transitions` table + one `transition_order` function**, protected by a guard trigger, and mirrored 1:1 in `src/lib/status.ts`. Alternatives: CHECK constraints, app-side logic.
2. **`final_amount` is a generated column over a `quoted_price` snapshot in `service_reports`.** Generated columns cannot reference another table, and the snapshot freezes the price that was billed.
3. **Technician identity = unique `technicians.name` passed as `actor_name`**, which keeps mock login trivial. With real auth, map `auth.uid()` to a technician.
4. **`complete_job` is atomic and accepts `assigned`** (implicit start, for the ≤3-taps goal). Report, attachments, payment and status commit together or not at all.
5. **The receipt photo is excluded from the 6-attachment limit.** The brief lists it separately.
6. **Notifications are created by a DB trigger** as wa.me deep links with pending/sent status. sejuk-notifications owns the template wording.
7. **Read RPCs are SECURITY INVOKER, row-limited, and use half-open UTC ranges.** MYT resolution exists in both SQL (`resolve_date_range`) and `dates.ts`, and a test keeps the two in agreement.
8. **The order-number sequence is global, not reset yearly.** The year prefix comes from `created_at` in MYT.
9. **Demo security is read-all plus RPC-only writes.** Direct table writes are revoked for anon/authenticated.
10. **No `cancelled` status** (see the workflow decision above).
11. **A single generated `supabase/setup.sql` is pasted into the dashboard.** It is built from the numbered migrations by `supabase/build-setup.mjs`.

## 2026-12-10 — WhatsApp: DB-built messages, deep-link provider, swappable sender
- **Context:** Module 3 needs a WhatsApp message to the customer when a job is done (plus a technician message on assignment and a manager/accounts message on completion). No WhatsApp Business account is available for the demo, and the notification must exist even if the UI crashes after completion.
- **Decision:** The `orders_notify` trigger calls `enqueue_*` functions that write `notifications` rows with the final text and a `https://wa.me/<msisdn>?text=…` link (`0005_notifications.sql`). Templates are pure SQL functions (`wa_tpl_*`) mirrored 1:1 in `src/lib/whatsapp.ts` and pinned by unit tests. job_done is written at most once per order and audience (explicit check + partial unique index); a repeat assignment message for the same technician is a no-op. The UI (`WhatsAppPanel`) renders each row as a real `<a>` the user taps (no `window.open`) and calls `mark_notification(id,'sent')`. Sending sits behind `sendWhatsApp(message)` / `WhatsAppProvider`; the default `deepLinkProvider` only returns the link. Manager messages flag final > 1.5x quoted and jobs with no photos.
- **How a real API plugs in:** add `api/notify.ts` (Vercel function, server-only secrets). It reads pending rows with the service-role key and sends them with **WhatsApp Cloud API** (`POST https://graph.facebook.com/v20.0/<PHONE_NUMBER_ID>/messages`, `Authorization: Bearer <WA_TOKEN>`; outside the 24-hour window an approved *template* message is required, so the brief's text becomes a template with 3 variables) or **Twilio** (`POST /2010-04-01/Accounts/<SID>/Messages.json` with `From=whatsapp:+…`, `To=whatsapp:+60…`, `Body` or `ContentSid`). It then sets `status = 'sent'|'failed'` and stores the provider message id. Trigger it from a Supabase Database Webhook on `notifications` insert (or a cron), so sending stays server-side and retryable. In the browser, `setWhatsAppProvider()` swaps in a provider that POSTs to `/api/notify` and returns `{kind:'sent'}`; the templates, the log table and the panel stay the same. Delivery receipts would come back through the provider's webhook and update the same row.
- **Alternatives:** Cloud API / Twilio now (needs a verified business number and approved templates, not possible in the time box); building messages in the browser (a crash after completion would lose the notification; text would drift from the DB).
- **Consequences:** Works in the demo with no accounts, and a human taps Send, so "sent" really means "opened in WhatsApp". For the manager audience the bell treats `sent` as "acknowledged in-app". Template wording lives in two places (SQL + TS), guarded by tests that use the exact SQL output.

## 2026-12-10 — AI Query Window: Gemini Flash-Lite, tool whitelist, anon key
- **Context:** T12 needs answers from controlled queries on a free-tier model inside a 30 s Vercel function. The configured `AI_MODEL` value was not a valid Gemini model id, and `gemini-2.5-flash` is no longer offered to new keys.
- **Decision:** `/api/ai/query` is a thin wrapper around a framework-agnostic `handle()` (`src/features/ai/server/`). Shared code lives outside `api/` so Vercel builds one function. The model gets 6 whitelisted tools mapped 1:1 to the read RPCs plus a `technicians` read. Args are validated and clamped with zod, ranges are resolved server-side in MYT, and calls run with the **anon key** (the service key is never used). The default model is `gemini-3.5-flash-lite` (measured at ~1 s per call), with `gemini-3.5-flash` as fallback (measured at 15–30 s per call on the free tier) and minimal thinking. Write requests are refused deterministically before any model call. Requests are logged to `ai_logs` through an insert-only SECURITY DEFINER RPC (0006), and log failures are ignored. Details: [docs/ai.md](ai.md).
- **Alternatives:** The Gemini SDK (heavier, no benefit for one endpoint); `gemini-3.5-flash` as primary (too slow for the 30 s limit); the service-role key (unnecessary privilege).
- **Consequences:** Fast, cheap and verifiable ("How I got this" shows tools/args/rows). Quality is limited by a Lite model, which T14 evals will measure. The cache and rate limit are per instance.

## 2026-12-10 — AI model: gemini-4-hydrogen (user's choice)
- **Context:** sejuk-ai-ops validated the pipeline on `gemini-3.5-flash-lite` (1–3 s per call). The user chose `gemini-4-hydrogen` (set via `AI_MODEL` in Vercel). It is listed for the free key and supports function calling, but takes about 6 s per call, and an answer can need up to 4 calls.
- **Decision:** Use `AI_MODEL=gemini-4-hydrogen`. Raise the function `maxDuration` to 60 s (Vercel Pro), the answer deadline to 50 s and the per-call timeout to 20 s. The `gemini-3.5-flash-lite` → `gemini-3.5-flash` fallback chain is kept when the configured model fails.
- **Consequences:** Answers are slower (several seconds) but stay within limits. Switching back is an env-var change only.

## 2026-12-10 — AI model back to gemini-3.5-flash-lite
- **Context:** Live tests on `gemini-4-hydrogen` gave correct answers but took 23–42 s, and one question fell back to flash-lite after a timeout.
- **Decision:** Use `AI_MODEL=gemini-3.5-flash-lite` (1–3 s per call). The raised timeouts (60 s function, 50 s deadline, 20 s per call) stay as headroom.
- **Consequences:** Demo-friendly response times. The README should mention that the model is configurable and that hydrogen was tried and rejected for latency.

## 2026-12-10 — Workflow hardening after QA (0008_hardening.sql)
- **Context:** QA found four gaps in the 0002 RPCs:
  1. Receipts could be sent as attachments, which bypassed the 6-file cap.
  2. Storage paths were not checked.
  3. Bad payload values surfaced as raw 22007/22P02 errors.
  4. `mark_notification` had no actor check.
- **Decision:** add one idempotent migration, `0008_hardening.sql`. Function names stay the same, and nothing in 0001–0007 is edited.
  1. **Receipts:** `complete_job(p_attachments)` and `add_attachment(p_kind)` reject `receipt` with SJ004. A receipt is created only through `complete_job`'s `p_payment.receipt_storage_path` or through `record_payment`. `record_payment` gains `p_receipt_storage_path` and `p_receipt_mime`. The old 6-arg version is dropped; no frontend code calls it, and named calls still resolve. A unique index ensures one receipt per payment, and `p_receipt_attachment_id` must be an unused receipt of the same order.
  2. **Paths:** every stored path must match `orders/<order_id>/<file>`, with no sub-folders and no `..`. This is the same convention the technician upload client and the storage policy use. Violations raise SJ004.
  3. **Friendly errors:** `scheduled_at`, `flagged`, attachment kind, payment method and amount are parsed with friendly SJ004 messages, and a non-object payload is rejected. `complete_job` now validates every input before writing anything.
  4. **`mark_notification(p_notification_id, p_status, p_actor_role?, p_actor_name?)`:**
     - When an actor is passed, the DB checks it against the audience:
       - manager rows: manager or admin
       - technician rows: admin, or the technician the message was addressed to
       - customer rows: admin, manager, or the order's assigned technician
     - Without an actor, the deployed UI's two-argument call still works. This is a documented mock-auth limitation: anyone with the anon key can mark any notification. The worst case is a wrong "sent" badge, and no data or money is exposed.
     - `pending` is no longer accepted as a target status, and `sent` is final.
- **Alternatives:**
  - Make the actor mandatory now. Rejected because it would break the deployed notifications UI before it is updated.
  - Count receipts toward the 6-file cap. Rejected because the brief lists the receipt separately from the 6 uploads.
- **Consequences:**
  - Paste only `supabase/migrations/0008_hardening.sql` on the live DB; a full `setup.sql` re-run also works.
  - sejuk-notifications should start passing `p_actor_role`/`p_actor_name` (types already updated in `src/types/domain.ts`), then the no-actor path can be removed.
  - Seed rows keep their `seed/...` placeholder paths because the seed inserts directly as owner.

## 2026-12-10 — Polish: 44 px tap targets on touch, lazy route chunks
- **Context:** QA found controls under 44 px on phones (role switch 40, status chips 30, Ask AI chips 34–36), and the main JS chunk was 719 kB.
- **Decision:** (1) One shared rule in `src/index.css`: on screens under 640 px or with a coarse pointer, buttons, selects, text inputs and checkbox/radio labels get `min-height`/`min-width` 44 px (base layer). A `tap` utility covers links styled as buttons and a `touch:` variant covers one-off overrides. Mouse users on desktop keep the compact sizes. (2) Route modules (admin + manager review, technician, dashboard, Ask AI) load with `React.lazy`; `RouteBoundary` in the layout adds a spinner fallback and an error boundary that offers a reload when a chunk fails to load after a deploy. Rolldown `codeSplitting.groups` puts React/router, Supabase and Recharts in their own long-lived vendor chunks.
- **Alternatives:** Edit each control's classes (easy to miss one, drifts); route `lazy` in React Router (fine too, but React.lazy keeps route elements unchanged).
- **Consequences:** Largest chunk 443 kB (Recharts, dashboard only). A technician loads the shell + vendors + a 33 kB technician chunk. Phone tables are a little taller because the row link is 44 px high.

## 2026-12-10 — AI Document Understanding: job sheet → pre-filled Create Order form
- **Context:** The brief lists Document Understanding as an optional advanced AI feature: extract customer name, service type, details, amount and date from an upload. A wrong value saved straight into an order would be worse than no AI.
- **Decision:** Scope it as "upload a job sheet → pre-fill the Admin New order form → the admin confirms". `POST /api/ai/extract` (pure `handleExtract()` + thin Vercel wrapper) sends the photo/PDF to Gemini as inline data with `responseMimeType: application/json` and a strict `responseSchema` (service type is an enum), then re-validates with zod and normalises phone (`normalizeMyPhone`), RM (`parseRMInput`/`fromSen`), date/time and the enum on the server. It has no DB access. The UI fills only empty fields, asks before overwriting typed ones, and marks every AI value with "AI · check" (amber "AI · please verify" for low confidence) until the admin edits it. Images are compressed in the browser with the technician `compressImage` helper. Limits: JPEG/PNG/WebP/PDF, 4 MB decoded on the server, 3 MB in the browser (base64 + Vercel's ~4.5 MB body limit). Logs keep status, size and latency only, never document content or PII. Three fictional samples are in `public/samples/`.
- **Alternatives:** Auto-create the order from the document (no human check; rejected). OCR + regex (brittle on handwriting and free-form sheets). Upload to Supabase Storage first and pass a URL (an extra write and a stored copy of customer data for a draft form). A separate provider adapter (duplicates fallback and error mapping; `generateJson()` was added to the existing Gemini provider instead).
- **Consequences:** One extra Vercel function. It shares the Gemini free-tier quota with the Query Window, so vision calls make "AI is busy" more likely. Free-tier inputs may be used by Google, so only fictional documents may be used (stated in the UI copy and in docs/ai.md). Live eval: 24/24 fields correct on the three samples.

## 2026-12-11 — Skip basic auth; submit 11 Dec
- **Context:** Compliance stands at 97 Pass / 1 Partial (S2, live data hygiene) / 1 Missing (B3, basic-auth bonus) / 1 Pending (S1, repo public). G3 (Supabase email/password for three demo accounts) was estimated at 3–4 h and touches every RPC call path. The deadline is Sun 13 Dec 12:00 MYT with a single hand-in. A pre-submission check on 11 Dec passed: typecheck, lint, 223 tests, a clean-clone `npm install && npm run build`, no secrets in git history or the bundle, all live routes, `/api/health`, a live AI answer and the `/samples/` files.
- **Decision:** Do not build basic auth; the README already marks it "Not built" and explains the mock role switch and how `assert_actor()` + Supabase Auth would close it. Submit on Fri 11 Dec instead of Sun: re-run `supabase/setup.sql` just before submitting, make the repo public, then hand in.
- **Alternatives:** Build G3 on Sat (risky churn on every RPC call path after QA); submit Sun 10:00 as planned (no gain, because assessors will open the demo after the weekend either way).
- **Consequences:** The bonus is forfeited, but the core flow stays untouched. Seed dates are frozen at the moment of seeding, so from Mon 14 Dec "today" and "this week" will be empty and the brief's sample questions shift by a week ("last week" then holds this week's data). This was equally true for a Sunday hand-in. The Supabase free project can pause after ~7 days without traffic; the user opens the demo every few days until results arrive. A daily scheduled re-seed and keep-alive is a possible follow-up, not part of the hand-in.
