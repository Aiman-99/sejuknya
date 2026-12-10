# Assessment brief — Programmer Assessment: Operations System + AI Challenge

Source: Auto Talent (Utopia Group) take-home, Software Developer role. Condensed from the brief PDF.

## Deadline and hand-in
- **Submit by 13/12/2026 (Sunday) 12:00 PM MYT.**
- Hand in **once**; submitting closes the assessment.
- Form: GitHub repository link (preferred), live demo link (Vercel/Netlify/Firebase), short note ("what you built, what to look at first"), optional ZIP (one file, ≤ 25 MB). At least one link or the ZIP.

## Company
Sejuk Sejuk Service Sdn Bhd (fictional): aircond installation, servicing, repair for homes and businesses. 5 branches, 40+ technician teams. Admin on desktop, technicians on mobile.
Goal: digitise Order → Assignment → Service Completion → Manager / Accounts Review.

## What they assess
Real-world business workflows · systems and data models, not just pages · clean, practical UI · AI integrated into business tools · clear explanation of technical decisions. One or more modules; thinking > module count. One or two solid, well-explained modules is enough.

## Preferred stack
React · Tailwind CSS · Supabase (DB) · Supabase Storage · Vercel · simple mock login / role switch (Admin, Technician, Manager). Real auth not required; bonus if basic auth.
AI: OpenAI / Claude / Gemini; Node.js / serverless backend; data via Supabase queries / backend functions. **AI must answer from structured data retrieved through controlled queries, not unrestricted DB access.**

## Workflow and rules
1 Admin creates order → 2 Technician receives job → 3 Technician completes → 4 System sends notification → 5 Manager reviews → 6 Dashboard updates metrics.
States: New → Assigned → In Progress → Job Done → Reviewed → Closed.
Rules: only Admin assigns technicians; only the assigned technician marks complete; managers review completed jobs; key actions traceable. Need not be fully enforced, but the design must consider them.

## Module 1 — Admin Portal · Order Submission
Fields: Order No (auto), Customer Name, Phone, Address, Problem Description, Service Type (dropdown), Quoted Price, Assigned Technician, Admin Notes.
Skills: responsive form, clean UI; auto-generated ID + DB write. Bonus: order summary after submit; WhatsApp notification to technician.

## Module 2 — Technician Portal · Service Job
Speed and simplicity on mobile (mobile-first web or app).
Fields: Order ID (read-only), Work Done, Extra Charges, upload ≤ 6 photos/video/PDF, Final Amount (auto-calculated), Remarks, Technician Name, Timestamp. Optional: Payment Amount, Payment Method, Receipt Photo.
Skills: mobile-friendly UI; file upload; writing completion data. Bonus: WhatsApp feedback message to customer; notify manager/accounts on completion.
Sample: `{ "orderId": "ORDER1234", "customerName": "Ahmad", "address": "No. 12, Jalan Sejuk, Shah Alam", "service": "Aircond cleaning", "assignedTechnician": "Ali", "status": "Pending" }`. Mock technicians: Ali, John, Bala, Yusoff.

## Module 3 — WhatsApp Notification Trigger
Trigger: status = Job Done. Method: WhatsApp deep link with pre-filled message.
Template: "Hi {{Customer Name}}, Job {{Order ID}} has been completed by Technician {{Name}} at {{Time}}. Please check and leave feedback. Thank you!"
Skill: back-end trigger logic + API / deep-link integration.

## Bonus — KPI Dashboard
Metrics: Technician, Jobs Completed, Total Amount, Postpone / Reschedule. UI: cards, leaderboard, simple charts. Focus: aggregation, clear visualisation. Weekly minimum; extra views are a bonus.

## AI Module — Operations Query Window
Managers ask e.g. "What jobs did technician Ali complete last week?", "Which technician completed the most jobs this week?", "How many jobs were completed today?"
Flow: question → system interprets → DB retrieves → AI formats. Example: "Technician Ali completed 3 jobs last week: ORDER1234 – Cleaning, ORDER1237 – Repair, ORDER1241 – Gas refill".
Focus: AI–data integration, relevant retrieval, clear responses, handling limitations.

## Optional advanced AI
- Workflow Supervisor: flag final amount ≫ quoted; job done without photos.
- Document Understanding: extract customer name, service type, details, amount, date from uploads.
- Operational Insight: "Which technician might be overloaded this week?" → "Bala completed 11 jobs this week, significantly above team average."

## README must cover
What you built · tech stack · architecture decisions · challenges/assumptions · how AI was integrated · limitations · supported AI query types · AI limitations. Optional self-assessment: easiest module, hardest module, production improvements, how AI tools were used.

## Design
No logo. Clean UI, simple UX, practical — a real internal operations tool.
