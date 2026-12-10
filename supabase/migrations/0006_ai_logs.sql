-- =============================================================================
-- 0006_ai_logs.sql — request log for the AI Query Window (/api/ai/query)
-- Drafted by sejuk-ai-ops.
--
--   * One row per question: question, answer, tools + validated args + row
--     counts (jsonb), tokens, latency, status, model.
--   * Write-only for the browser roles: anon/authenticated may only call
--     log_ai_request() (SECURITY DEFINER). They cannot read, update or delete
--     rows (RLS on, no policies, table privileges revoked). Read the log in the
--     Supabase dashboard (postgres / service_role).
--   * Idempotent. The endpoint keeps working if this file is not applied yet:
--     log failures are ignored.
-- =============================================================================

create table if not exists public.ai_logs (
  id             bigint generated always as identity primary key,
  created_at     timestamptz not null default now(),
  question       text not null,
  answer         text,
  status         text not null,
  model          text,
  tool_calls     jsonb not null default '[]'::jsonb,
  input_tokens   int,
  output_tokens  int,
  latency_ms     int,
  error          text,
  constraint ai_logs_status_chk check (status in ('ok', 'refused', 'cached', 'busy', 'timeout', 'error'))
);

create index if not exists ai_logs_created_at_idx on public.ai_logs (created_at desc);

alter table public.ai_logs enable row level security;
revoke all on table public.ai_logs from public, anon, authenticated;

create or replace function public.log_ai_request(
  p_question       text,
  p_answer         text default null,
  p_status         text default 'ok',
  p_model          text default null,
  p_tool_calls     jsonb default '[]'::jsonb,
  p_input_tokens   int default null,
  p_output_tokens  int default null,
  p_latency_ms     int default null,
  p_error          text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_question is null or btrim(p_question) = '' then
    return;
  end if;
  insert into public.ai_logs (question, answer, status, model, tool_calls, input_tokens, output_tokens, latency_ms, error)
  values (
    left(p_question, 1000),
    left(p_answer, 4000),
    case when p_status in ('ok', 'refused', 'cached', 'busy', 'timeout', 'error') then p_status else 'error' end,
    left(p_model, 80),
    case when jsonb_typeof(p_tool_calls) = 'array' and length(p_tool_calls::text) <= 20000
         then p_tool_calls else '[]'::jsonb end,
    p_input_tokens,
    p_output_tokens,
    p_latency_ms,
    left(p_error, 500)
  );
end $$;

revoke execute on function public.log_ai_request(text, text, text, text, jsonb, int, int, int, text) from public;
grant execute on function public.log_ai_request(text, text, text, text, jsonb, int, int, int, text) to anon, authenticated, service_role;
