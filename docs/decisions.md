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
