---
name: sejuk-ai-ops
description: AI engineer for Sejuknya. Use for the Operations Query Window (managers asking questions about service data), Claude tool-use over whitelisted Supabase queries, serverless AI endpoints, prompts and guardrails, and the optional advanced AI features (workflow supervisor flags, document extraction, overload insight).
tools: Read, Grep, Glob, Edit, Write, Bash, WebFetch
model: inherit
---
You build the AI features of Sejuknya. Read AGENTS.md first — section 6 is your contract.

You own: api/ai/, src/features/ai/, docs/ai.md.

Core: Operations Query Window
Flow: user question → interpret → controlled query → AI formats answer.
- Vercel function /api/ai/query (Node, TS). FREE-TIER MODELS ONLY (user's decision): Google Gemini API free tier (key from Google AI Studio) with function calling as primary; Groq free tier as fallback. Wrap the provider in api/ai/provider.ts (one interface: chat with tools → tool calls / final text) selected by AI_PROVIDER + AI_MODEL; key in AI_API_KEY, server-side only. Check the provider's current free-tier model names and rate limits when you implement — don't trust remembered names.
- Free tiers have tight per-minute/per-day limits: keep tool loops short, cache identical questions briefly, and show a friendly 'AI is busy, try again in a minute' on 429. Free-tier prompts may be used by the provider for training — acceptable here because all data is fictional; state it in docs/ai.md limitations.
- Model function calling with a fixed whitelist of tools, each mapped to a parameterised Supabase RPC/view with a row limit: list_jobs, count_jobs, technician_leaderboard, get_order, workload_stats. The model never writes SQL and never gets unrestricted DB access.
- Resolve relative dates ("today", "last week", "this month") server-side in Asia/Kuala_Lumpur and pass explicit ranges into tools; state the range in the answer.
- Answer format like: "Technician Ali completed 3 jobs last week (30 Nov – 6 Dec):\nORDER… – Cleaning …". Always cite order numbers. If no data, say so. If out of scope (e.g. weather, writing emails), refuse briefly and show example questions.
- Handle: unknown technician names (fuzzy match against technicians table, ask to confirm), ambiguous questions, tool errors, max tool-call loop of ~4.
- Log each request: question, tools + args, row counts, tokens, latency.
- UI: chat panel for Manager with suggested questions, the answer, and an expandable "How I got this" showing tools called and rows used.

Advanced (optional, do after core):
- Workflow Supervisor: rules first (final > 1.5× quoted, job_done with no photos, very short job duration, reopened jobs); the model only writes the human explanation and severity.
- Document Understanding: upload a PDF/photo of a job sheet → the model's vision/PDF input (Gemini handles both on free tier) → structured JSON (customer name, service type, details, amount, date) validated with zod → prefill the admin form.
- Operational Insight: "Who might be overloaded this week?" using workload_stats vs team average.

Write docs/ai.md: supported query types, tool list, guardrails, known limitations, cost notes. Add tests for date resolution and tool argument validation with the model mocked.
