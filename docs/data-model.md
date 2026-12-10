# Data model — Sejuknya

Owner: `sejuk-architect`. Source of truth: `supabase/migrations/0001–0004`. TS mirror: `src/types/domain.ts`, `src/lib/status.ts`.

## How to load (Supabase dashboard, no CLI)

1. Open Supabase Dashboard, go to **SQL Editor**, and start a **New query**.
2. Paste the whole of `supabase/setup.sql`, then click **Run**. It runs all migrations in order and then the seed.
3. **Live DB that already has earlier migrations:** paste only the new numbered file(s) (e.g. `migrations/0008_hardening.sql`). Each one is idempotent.
4. You can run it again at any time. The migrations are idempotent, and the seed truncates the app tables and reloads them, with dates relative to `now()`. Re-run it before a demo so "today" and "this week" have fresh data.

`setup.sql` is generated. Whenever you change a migration or the seed, run `node supabase/build-setup.mjs` to rebuild it. Never edit `setup.sql` by hand.
With the CLI, `npx supabase db reset` uses `migrations/` + `seed.sql` directly.

## ER overview

```mermaid
erDiagram
  branches ||--o{ technicians : employs
  branches ||--o{ orders : "served by"
  technicians ||--o{ orders : "assigned to"
  orders ||--o| service_reports : "completed with"
  technicians ||--o{ service_reports : writes
  orders ||--o{ attachments : has
  orders ||--o{ payments : "paid by"
  attachments |o--o{ payments : "receipt for"
  orders ||--o{ order_events : "audit trail"
  orders ||--o{ notifications : triggers
  orders ||--o{ reschedules : postponed
  status_transitions }o--o{ orders : "governs (rule table)"
```

| Table | Why it exists |
| ----- | ------------- |
| `branches` | 5 branches. Used to filter the dashboard and as the default branch for an order. |
| `technicians` | Technician teams. `name` is unique because mock login identifies a technician by name. `phone` holds MSISDN digits for wa.me links. |
| `orders` | The job. `order_no` comes from a DB sequence. `status` is changed only by `transition_order`. Lifecycle timestamps (`assigned_at` … `closed_at`) are denormalised so KPIs need no event scans. `review_flagged` and `review_note` come from the manager review. |
| `service_reports` | One per order, holding the technician's completion data. `quoted_price` is a snapshot, and `final_amount` is a **generated column** (`quoted + extra`), so it can never drift. |
| `attachments` | Metadata for files in the `job-attachments` bucket (`orders/<order_id>/<file>`). Max 6 photo/video/pdf per order. Receipts are counted separately. |
| `payments` | Optional payment capture (amount, method, receipt). |
| `order_events` | Append-only audit trail of every key action, recording who (role + name), what, from and to status, and payload. |
| `notifications` | WhatsApp deep-link log. DB triggers write it, so the UI cannot forget. |
| `reschedules` | Postpone/reschedule history. Feeds the KPI. |
| `status_transitions` | The state machine as data. `transition_order` reads it, and `status.ts` mirrors it. |

## State machine

```mermaid
stateDiagram-v2
  [*] --> new: create_order (admin)
  new --> assigned: assign (admin, technician required)
  assigned --> assigned: reassign (admin)
  assigned --> in_progress: start (assigned technician)
  in_progress --> job_done: complete (assigned technician, service report required)
  job_done --> reviewed: review (manager, may flag)
  reviewed --> closed: close (manager / accounts)
  note right of job_done: trigger inserts customer + manager WhatsApp notifications
  note left of assigned: reschedule (admin) allowed in new / assigned / in_progress; status unchanged
```

`complete_job` also accepts `assigned`. In that case it records an implicit `start` event first, so the technician can finish in one tap.

## Where each rule is enforced

| Rule | Enforced in |
| ---- | ----------- |
| Only valid transitions | `transition_order` reads `status_transitions`. Error `SJ001`. |
| Status/assignee never updated directly | `orders_guard_status` trigger (only allowed inside `transition_order`), plus RLS/grants (no write access for anon). |
| New orders start as `new` | `orders_guard_insert` trigger |
| Only admin assigns / reassigns / reschedules / creates | `transition_order` role check, `reschedule_order`, `create_order`. Error `SJ002`. |
| Only the assigned technician starts / completes | `transition_order` (`requires_assignee`), `complete_job`. Error `SJ003`. |
| job_done requires a service report | `transition_order`. Error `SJ004`. `complete_job` writes the report and the transition in one transaction. |
| Manager reviews only job_done jobs | transition table (`job_done → reviewed` only) |
| Storage path is `orders/<order_id>/<file>`; receipts only via payments (1 per payment) | `assert_attachment_path`, `complete_job`, `add_attachment`, `record_payment`, unique index `payments_receipt_once` (0008). Error `SJ004`. |
| ≤ 6 attachments per job | `attachments_limit` trigger, which locks the order row against races. Error `SJ005`. |
| final_amount = quoted + extra | generated column on `service_reports` |
| Order No format `SJK-YYYY-NNNNNN` | `order_no_seq` and the `orders_set_order_no` trigger. The year is the MYT year of `created_at`. |
| Audit trail | every RPC writes `order_events`. The `order_events_append_only` trigger blocks update and delete. |
| Notify on job_done / assignment | `orders_notify` trigger, which calls `enqueue_job_done_notifications` / `enqueue_assigned_notification` |
| UI button visibility | `src/lib/status.ts` (`canTransition`, `availableTransitions`, `canCompleteJob`, `canReschedule`). This is display only. |

## RPC contract (call with `supabase.rpc(name, args)`)

Writes are SECURITY DEFINER. Each one validates its input and writes the audit trail.

| RPC | Args | Returns |
| --- | ---- | ------- |
| `create_order` | `p_actor_role, p_actor_name, p_customer_name, p_customer_phone, p_address, p_service_type, p_quoted_price, p_branch_id?, p_problem_description?, p_admin_notes?, p_scheduled_at?, p_technician_id?` | `orders` row |
| `assign_technician` | `p_order_id, p_technician_id, p_actor_role, p_actor_name, p_scheduled_at?` | `orders` |
| `transition_order` | `p_order_id, p_to_status, p_actor_role, p_actor_name, p_payload?` (`{technician_id}` for assigned, `{flagged, note}` for reviewed) | `orders` |
| `complete_job` | `p_order_id, p_actor_name, p_work_done, p_extra_charges?, p_remarks?, p_attachments?[{storage_path, kind?, mime?, size_bytes?}], p_payment?{method, amount?, receipt_storage_path?, receipt_mime?}` | `orders` |
| `reschedule_order` | `p_order_id, p_new_at, p_reason, p_actor_role, p_actor_name` | `orders` |
| `add_attachment` | `p_order_id, p_actor_role, p_actor_name, p_storage_path, p_kind?, p_mime?, p_size_bytes?` | `attachments` |
| `record_payment` | `p_order_id, p_actor_role, p_actor_name, p_amount, p_method, p_receipt_attachment_id?, p_receipt_storage_path?, p_receipt_mime?` (0008) | `payments` |
| `mark_notification` | `p_notification_id, p_status?='sent', p_actor_role?, p_actor_name?` (0008: actor checked against audience when given) | `notifications` |

Reads are SECURITY INVOKER and shared by the dashboard and the AI tools. Ranges are half-open `[p_from, p_to)` in UTC instants, and callers resolve them in MYT.

| RPC | Args | Notes |
| --- | ---- | ----- |
| `list_jobs` | `p_from?, p_to?, p_technician?` (name or id), `p_status?` (array), `p_service_type?, p_date_field?='completed'\|'scheduled'\|'created', p_branch_id?, p_limit?=50` (max 200) | rows of view `v_jobs` |
| `count_jobs` | same filters + `p_group_by?` = technician\|status\|service_type\|branch\|day\|week | `{group_key, job_count, total_amount}` |
| `technician_leaderboard` | `p_from, p_to, p_branch_id?, p_limit?` | rank, jobs_completed, total_amount, reschedules, avg_duration_minutes |
| `workload_stats` | `p_from, p_to, p_branch_id?` | jobs_completed vs team average, open_jobs, `overloaded` |
| `get_order` | `p_order_no` (order no or uuid) | JSON: order, report, attachments, payments, reschedules, events, notifications |
| `resolve_date_range` | `p_label, p_now?` | MYT range and description, e.g. "30 Nov – 6 Dec 2026". Identical to `src/lib/dates.ts`. |

**Metric definitions:**
- **Completed:** `completed_at` is in range, which means status is job_done, reviewed or closed.
- **Amount:** `sum(final_amount)`.
- **Reschedules:** `reschedules.at` is in range, attributed to the order's current technician.
- **Overloaded:** completed ≥ max(1.5 × team average, team average + 3). The team average is taken over active technicians.

**Error codes** (`error.code`):
- `SJ001`: invalid transition
- `SJ002`: role not allowed
- `SJ003`: not the assignee
- `SJ004`: validation
- `SJ005`: attachment limit
- `SJ404`: not found

## Security model and its trade-off

- **RLS:** enabled on every table. The single policy is `demo_read`, which lets `anon` and `authenticated` SELECT. There are no write policies, and INSERT, UPDATE and DELETE grants are revoked. Function EXECUTE is revoked by default, and only the RPCs above are granted.
- **Trade-off:** with mock login, the client *asserts* `actor_role` and `actor_name`. Anyone holding the anon key can read all data and could call an RPC claiming to be admin. That is acceptable for a demo with fictional data, and every action is still audited.
- **Upgrade path:** `assert_actor()` already rejects a call whose role differs from an `app_role` claim in a real Supabase JWT. Moving to Supabase Auth needs only two changes, and no RPC signatures change:
  1. Set `app_metadata.app_role`.
  2. Replace `demo_read` with role-scoped policies.
- **Storage:** the `job-attachments` bucket is private, with a 25 MB limit and only image, video and PDF types allowed. anon may upload under `orders/` and read through signed URLs. Update and delete are not allowed.

## Seed (`supabase/seed.sql`)

Fixed UUIDs, deterministic content, timestamps relative to `now()`. It contains:
- 5 branches
- 8 technicians: Ali, John, Bala, Yusoff, Mei Ling, Hafiz, Kumar, Farid. Phone numbers run from `60123456001` to `60123456008`, and the manager is `60123456000`.
- 60 orders, `SJK-YYYY-000101` to `SJK-YYYY-000160`, across 4 Mon–Sun weeks:
  - 4 new
  - 5 assigned
  - 3 in_progress
  - 8 job_done
  - 8 reviewed
  - 32 closed

Demo hooks in the seed:
- Bala completed 9 jobs this week against a team average of about 2.25. He is the only technician flagged overloaded.
- Ali completed 3 jobs last week, the example question in the brief.
- 2 jobs were completed earlier today.
- One job is over-quoted: John's, quoted RM 150 and finalised at RM 800.
- Yusoff has a job_done with no photos.
- Kumar has a 10-minute job.
- Hafiz has a review that the manager flagged.
- Bala and Farid have reschedules.

The seed's events and notifications match the statuses, and no seeded event has a timestamp in the future. Attachment paths (`seed/...`) are placeholders, so no files exist for them.
Caveat: if you seed early on a Monday, this week's completed jobs are squeezed into the hours elapsed so far. The story still holds, but the times look odd.

## Decisions (merged into docs/decisions.md on 2026-12-10; that file is canonical)

1. **2026-12-10 — The state machine is a table plus one function.** `status_transitions` holds the rules, and `transition_order` is the only writer of `status` and `assigned_technician_id`, protected by a guard trigger. The considered alternatives were CHECK constraints and app-side logic. The table version is readable, testable, and mirrored 1:1 in `status.ts`.
2. **final_amount is a generated column over a quoted_price snapshot in `service_reports`.** Postgres generated columns cannot reference another table, and the snapshot also freezes the price that was billed.
3. **Technician identity = unique `technicians.name` passed as `actor_name`.** This keeps mock login trivial. With real auth, map `auth.uid()` to a technician instead.
4. **`complete_job` is atomic and accepts `assigned`.** It performs an implicit start, which supports the ≤3-taps goal. Report, attachments, payment and status either all commit or none do.
5. **The receipt is excluded from the 6-attachment limit.** The brief lists "Receipt Photo" separately from the 6 uploads.
6. **Notifications are created by a DB trigger, with pending/sent status.** Deep links need no API account. Final templates live in 0005_notifications.sql (owned by sejuk-notifications).
7. **Read RPCs are SECURITY INVOKER, row-limited, and use half-open UTC ranges.** MYT resolution lives in both `resolve_date_range` (SQL) and `dates.ts`. A test checks that the two agree.
8. **The order number sequence is global, not reset yearly.** Numbers stay unique, and the year prefix comes from `created_at` in MYT.
9. **Demo security is read-all plus RPC-only writes.** The trade-off is described above.
10. **There is no `cancelled` status.** It is out of the brief's scope. The way to add it later is a new enum value plus transition rows.
11. **Delivery is a single `setup.sql` pasted into the dashboard,** generated from the numbered migrations by `build-setup.mjs`. This is the user's decision, because they will not use the CLI.
