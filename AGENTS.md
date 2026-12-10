# AGENTS.md — Sejuknya

Guidance for AI coding agents (and humans) working on **Sejuknya**, the internal
operations system for *Sejuk Sejuk Service Sdn Bhd* (fictional): air-conditioner
installation, servicing and repair across 5 branches and 40+ technician teams.

This file is the single source of truth for the agent team. Every agent in
`.claude/agents/` reads it before acting. If a decision here changes, update this
file first, then log the reason in [docs/decisions.md](docs/decisions.md).

---

## 1. What we are building

A technical-assessment submission that digitises the service workflow:

```
Order → Assignment → Service Completion → Manager / Accounts Review
```

| Module | Goal | Primary user / device | Owner agent |
| ------ | ---- | --------------------- | ----------- |
| 1 · Admin Portal | Create order, auto Order No, assign technician, summary, WhatsApp to tech | Admin · desktop | `sejuk-admin-portal` |
| 2 · Technician Portal | View my jobs, record work done, extra charges, ≤6 uploads, payment | Technician · mobile | `sejuk-technician-portal` |
| 3 · WhatsApp Trigger | On `job_done` → wa.me deep link to customer (+ notify manager) | System | `sejuk-notifications` |
| Bonus · KPI Dashboard | Jobs completed, total amount, postpone/reschedule, leaderboard, weekly | Manager · desktop | `sejuk-dashboard` |
| AI · Ops Query Window | Natural-language questions answered from controlled queries | Manager | `sejuk-ai-ops` |
| AI · Advanced (optional) | Workflow supervisor, document extraction, overload insight | Manager | `sejuk-ai-ops` |

> **Deadline: Sunday 13 Dec 2026, 12:00 PM MYT. Hand-in happens once and closes
> the assessment.** It needs a GitHub repo link, a live demo link, a short note and
> an optional ZIP of up to 25 MB. Full brief: [docs/brief.md](docs/brief.md).
>
> Time-box (about 3 days): **Day 1**: schema, seed, state machine, Admin portal.
> **Day 2**: Technician portal, WhatsApp trigger, AI Query Window.
> **Day 3 (morning)**: dashboard if time allows, QA pass, README, deploy. Freeze
> features by Sat 12 Dec night. If time runs short, cut the advanced AI first and
> the dashboard second. Never cut the README.

Assessment priorities (from the brief): **systems & data-model thinking, clean
practical UI, real AI-on-data integration, and clearly explained decisions.**
Depth and explanation beat module count.

---

## 2. The agent team

| Agent | Role | Writes code? |
| ----- | ---- | ------------ |
| `sejuk-lead` | Tech lead / orchestrator. Breaks work down, picks the owner agent, keeps AGENTS.md and decisions.md current, resolves conflicts between agents. | Docs only |
| `sejuk-architect` | Data model, Supabase schema + migrations, RLS, status state machine, audit trail, seed data, shared types. | Yes (`supabase/`, `src/lib/`, `src/types/`) |
| `sejuk-admin-portal` | Module 1 + app shell, role switch / login, order list & detail, assignment. | Yes (`src/features/admin/`, `src/app/`) |
| `sejuk-technician-portal` | Module 2, mobile-first job flow, file upload to Supabase Storage, payment capture. | Yes (`src/features/technician/`) |
| `sejuk-notifications` | Module 3, WhatsApp message templates + deep links, notification log, manager/accounts alerts. | Yes (`src/features/notifications/`, `api/notify*`) |
| `sejuk-dashboard` | KPI dashboard: SQL views/RPCs for aggregation, cards, leaderboard, charts. | Yes (`src/features/dashboard/`, `supabase/` views) |
| `sejuk-ai-ops` | AI Query Window + advanced AI. Serverless functions, tool-use over whitelisted queries, prompts, guardrails. | Yes (`api/ai/`, `src/features/ai/`) |
| `sejuk-qa` | Tests, workflow-rule checks, accessibility & mobile checks, code review before merge. | Tests only |
| `sejuk-docs` | README for submission: what/why/how, AI query types, limitations, self-assessment. | Docs only |

**How to talk to them:** in a Claude Code session opened in this folder, ask
naturally ("ask sejuk-architect to design the orders table") or @-mention the
agent. Agents return a report; the main session relays it.

**Hand-off protocol**

1. Changing a shared contract (schema, status enum, types in `src/types/`, an
   API shape) → `sejuk-architect` owns it. Other agents propose, architect applies.
2. Every non-trivial choice gets one entry in `docs/decisions.md`
   (`## YYYY-MM-DD — title` · Context · Decision · Alternatives · Consequences).
3. Before a feature is called done, `sejuk-qa` reviews it.
4. Agents stay inside their folders; touching another agent's folder means
   saying so in the report.

---

## 3. Stack (preferred by the brief — keep it unless decisions.md says otherwise)

| Layer | Choice |
| ----- | ------ |
| Front-end | React 19 + Vite + TypeScript |
| Styling | Tailwind CSS (+ small headless components; no heavy UI kit) |
| Data / DB | Supabase Postgres (`@supabase/supabase-js`) |
| Files | Supabase Storage bucket `job-attachments` |
| Server logic | Vercel Serverless Functions in `/api` (Node.js, TS) |
| AI | **Free tier only.** Google Gemini API (free key from Google AI Studio, no card) with function calling; Groq free tier as fallback. Called through a small provider adapter (`api/ai/provider.ts`) chosen by `AI_PROVIDER` / `AI_MODEL`, so the model can be swapped without code changes. Key server-side only |
| Charts | Recharts |
| Tests | Vitest + Testing Library; SQL checks via seed + RPC tests |
| Deploy | Vercel (web + `/api`), Supabase cloud |
| Login | Mock role switch (Admin / Technician / Manager) + bonus Supabase email auth |

Secrets: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (client),
`SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER`, `AI_MODEL`, `AI_API_KEY` (server only, never `VITE_`).
Schema is loaded by pasting `supabase/setup.sql` into the Supabase dashboard SQL editor (no CLI).
`.env.local` is git-ignored; `.env.example` lists the names.

---

## 4. Planned layout

```
sejuknya/
  AGENTS.md  CLAUDE.md  README.md
  docs/            decisions.md, data-model.md, ai.md
  supabase/
    migrations/    numbered SQL migrations (schema, RLS, views, RPCs)
    seed.sql       branches, technicians (Ali, John, Bala, Yusoff, …), demo orders over several weeks
  api/             Vercel functions: ai/query.ts, ai/supervisor.ts, ai/extract.ts, notify.ts
  src/
    app/           shell, router, role switch, layout
    features/
      admin/  technician/  notifications/  dashboard/  ai/
    lib/           supabase client, status machine, money, dates (Asia/Kuala_Lumpur)
    types/         shared domain types (generated from DB where possible)
  tests/
```

---

## 5. Domain model (owned by `sejuk-architect`)

```
branches         id, name, city
technicians      id, name, phone, branch_id, active
orders           id uuid, order_no text UNIQUE  -- e.g. SJK-2026-000123, generated by DB sequence
                 customer_name, customer_phone, address, problem_description,
                 service_type (enum), quoted_price numeric(10,2),
                 assigned_technician_id, branch_id, admin_notes,
                 status (enum), scheduled_at, created_by, created_at, updated_at
service_reports  order_id (1:1), work_done, extra_charges numeric(10,2),
                 final_amount numeric(10,2)  -- = quoted_price + extra_charges, computed server-side
                 remarks, technician_id, completed_at
attachments      id, order_id, kind (photo|video|pdf|receipt), storage_path, mime, size  -- max 6 per report
payments         id, order_id, amount, method (cash|transfer|card|ewallet), receipt_attachment_id, received_at
order_events     id, order_id, actor_role, actor_name, action, from_status, to_status, payload jsonb, at
                 -- append-only audit trail ("key actions should be traceable")
notifications    id, order_id, channel (whatsapp), audience (technician|customer|manager),
                 message, deep_link, status, created_at
reschedules      id, order_id, reason, old_at, new_at, at   -- feeds Postpone/Reschedule KPI
```

Service types: `installation`, `cleaning`, `repair`, `gas_refill`, `inspection`, `dismantle`.

### Status state machine

```
new → assigned → in_progress → job_done → reviewed → closed
```

| Transition | Allowed role | Rule |
| ---------- | ------------ | ---- |
| create (`new`) | Admin | |
| `new → assigned` (and reassign) | **Admin only** | technician required; reassign only while `assigned`, never after work starts |
| `assigned → in_progress` | Assigned technician | |
| `in_progress → job_done` | **Assigned technician only** | service report required; fires WhatsApp trigger |
| `job_done → reviewed` | Manager | can flag issues |
| `reviewed → closed` | Manager / Accounts | |
| reschedule (any pre-`job_done`) | Admin | writes `reschedules` row |

The six states are exactly the brief's; do not add states (e.g. `cancelled`) without a decision entry. See docs/decisions.md.

Enforce in **one** place: a Postgres function `transition_order(order_id, to_status, actor)`
that validates the move, writes `order_events`, and returns the row. The UI only
calls it — it never updates `status` directly. The same table lives in
`src/lib/status.ts` purely to show/hide buttons.

Money is `numeric(10,2)` in DB and handled as integer sen in TS; never float math.
Times are stored UTC (`timestamptz`) and shown in `Asia/Kuala_Lumpur`.
"This week" = Monday–Sunday in MYT.

---

## 6. AI rules (owned by `sejuk-ai-ops`)

The brief requires answers **from structured data retrieved through controlled
queries, never unrestricted DB access.** Therefore:

1. The model never writes SQL and never sees the service-role key.
2. `/api/ai/query` uses Claude **tool use** with a fixed whitelist, e.g.
   `list_jobs({technician?, status?, service_type?, date_range})`,
   `count_jobs({status?, date_range, group_by?})`,
   `technician_leaderboard({date_range, metric})`,
   `get_order({order_no})`, `workload_stats({date_range})`.
   Each tool maps to a parameterised Supabase RPC/view with a row limit.
3. Relative dates ("last week", "today") are resolved **server-side** in MYT and
   echoed back in the answer ("Last week = 30 Nov – 6 Dec 2026").
4. Answers cite order numbers; if the data does not answer the question, say so —
   no guessing, no outside knowledge. Out-of-scope questions get a polite refusal
   with example questions.
5. Every AI call is logged (question, tools called, row counts, latency) for
   the README's "limitations" section and for debugging.
6. Advanced: supervisor flags are rule-based first (final > 1.5× quoted, no photos,
   job_done < 15 min after in_progress), AI only writes the explanation.

---

## 7. Commands (fill in once scaffolded)

| Task | Command |
| ---- | ------- |
| Install | `npm install` |
| Dev | `npm run dev` |
| Tests | `npm test` |
| Type check | `npm run typecheck` |
| Lint | `npm run lint` |
| DB reset + seed | paste `supabase/setup.sql` into Supabase dashboard → SQL editor → Run |

---

## 8. Conventions

- TypeScript strict. No `any` in domain code.
- Feature folders own their components, hooks and queries.
- UI: desktop-first for Admin/Manager, **mobile-first, thumb-reachable, ≤3 taps**
  for Technician. Large tap targets, works on slow 4G, camera capture via
  `<input type="file" accept="image/*,video/*,application/pdf" capture>`.
- Accessible: labels on every input, visible focus, colour is never the only signal.
- Commits: small, imperative subject, one feature per commit.
- Never commit `.env*` (except `.env.example`) or real customer data.
