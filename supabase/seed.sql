-- =============================================================================
-- seed.sql — deterministic demo data for Sejuknya
-- Owner: sejuk-architect.
--
-- * Re-runnable: truncates all app tables first.
-- * Deterministic content (fixed UUIDs, names, prices); timestamps are relative
--   to now() so "today / this week / last week" always have data.
-- * Inserts rows directly as the table owner (bypassing the RPCs) but writes the
--   same order_events / notifications the RPCs would, so the audit trail matches.
--
-- Story the data tells (for the dashboard and AI demos):
--   * 60 orders over the last 4 weeks (Mon–Sun MYT weeks), every status present.
--   * Bala completed 9 jobs this week (team average ~2) -> overloaded.
--   * Ali completed 3 jobs last week (the brief's example question).
--   * 2 jobs completed "today" (always earlier today, whenever you run it).
--   * Over-quoted job: John, quoted RM 150 -> final RM 800 (SJK row with extra RM 650).
--   * job_done with no photos: Yusoff, this week.
--   * Suspiciously short job (10 min in_progress -> job_done): Kumar, this week.
--   * Reviewed + flagged by manager: Hafiz, this week.
--   * Reschedules on Bala and Farid jobs.
--   Attachments point at placeholder storage paths (seed/...) — no real files.
-- =============================================================================

truncate table
  public.notifications, public.payments, public.attachments, public.service_reports,
  public.reschedules, public.order_events, public.orders, public.technicians, public.branches
  restart identity cascade;

-- ---------------------------------------------------------------------------
-- Branches and technicians (fixed UUIDs so the UI / tests can reference them)
-- ---------------------------------------------------------------------------
insert into public.branches (id, code, name, city) values
  ('b0000000-0000-4000-8000-000000000001', 'SHA', 'Shah Alam',     'Shah Alam'),
  ('b0000000-0000-4000-8000-000000000002', 'PJY', 'Petaling Jaya', 'Petaling Jaya'),
  ('b0000000-0000-4000-8000-000000000003', 'CHR', 'Cheras',        'Kuala Lumpur'),
  ('b0000000-0000-4000-8000-000000000004', 'JHB', 'Johor Bahru',   'Johor Bahru'),
  ('b0000000-0000-4000-8000-000000000005', 'PNG', 'Penang',        'George Town');

insert into public.technicians (id, name, phone, branch_id) values
  ('a0000000-0000-4000-8000-000000000001', 'Ali',      '60123456001', 'b0000000-0000-4000-8000-000000000001'),
  ('a0000000-0000-4000-8000-000000000002', 'John',     '60123456002', 'b0000000-0000-4000-8000-000000000002'),
  ('a0000000-0000-4000-8000-000000000003', 'Bala',     '60123456003', 'b0000000-0000-4000-8000-000000000003'),
  ('a0000000-0000-4000-8000-000000000004', 'Yusoff',   '60123456004', 'b0000000-0000-4000-8000-000000000004'),
  ('a0000000-0000-4000-8000-000000000005', 'Mei Ling', '60123456005', 'b0000000-0000-4000-8000-000000000005'),
  ('a0000000-0000-4000-8000-000000000006', 'Hafiz',    '60123456006', 'b0000000-0000-4000-8000-000000000001'),
  ('a0000000-0000-4000-8000-000000000007', 'Kumar',    '60123456007', 'b0000000-0000-4000-8000-000000000002'),
  ('a0000000-0000-4000-8000-000000000008', 'Farid',    '60123456008', 'b0000000-0000-4000-8000-000000000003');

-- ---------------------------------------------------------------------------
-- Orders + their history
-- ---------------------------------------------------------------------------
do $seed$
declare
  tz constant text := 'Asia/Kuala_Lumpur';
  v_now        timestamptz := now();
  v_week_start timestamptz := date_trunc('week', now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur';
  v_today      timestamptz := date_trunc('day',  now() at time zone 'Asia/Kuala_Lumpur') at time zone 'Asia/Kuala_Lumpur';
  admin_name   constant text := 'Aisyah (Admin)';
  mgr_name     constant text := 'Mr. Tan (Manager)';

  names text[] := array[
    'Ahmad bin Ismail', 'Siti Nurhaliza Rahman', 'Tan Wei Ming', 'Lim Mei Hua', 'Rajesh a/l Subramaniam',
    'Nur Aisyah Kamal', 'Wong Kok Leong', 'Kavitha a/p Ramasamy', 'Mohd Faizal Hamzah', 'Chong Li Ying',
    'Ong Boon Hock', 'Farah Hanim Yusof', 'Muthu a/l Krishnan', 'Lee Chee Keong', 'Zulkifli Abdullah',
    'Ng Siew Lan', 'Priya a/p Devan', 'Hairul Azman', 'Teoh Kar Wai', 'Roslan bin Daud',
    'Goh Pei Shan', 'Azlina Mohd Noor', 'Selvam a/l Raju', 'Chan Yee Ling', 'Khairul Anuar',
    'Yap Siew Mei', 'Norhayati Salleh', 'Lau Chee Seng', 'Ganesh a/l Murugan', 'Fatimah Zahra',
    'Kedai Runcit Pak Mat', 'Restoran Selera Kampung', 'Klinik Mediviron Seksyen 7', 'Tadika Cahaya Kasih', 'Pejabat Guaman Ismail & Co',
    'Ho Jia Hui', 'Shahrul Nizam', 'Leong Wai Kit', 'Nurul Izzah Ahmad', 'Saravanan a/l Pillai',
    'Koh Swee Lin', 'Amirul Hakim', 'Tay Boon Keat', 'Jasmine Kaur', 'Ismail bin Ahmad',
    'Cheah Soo Lin', 'Hafizah Rosli', 'Vinod a/l Nair', 'Lim Kah Hoe', 'Rohani Bakar',
    'Kwan Mun Yee', 'Azman Hashim', 'Chua Hock Seng', 'Puspa a/p Velu', 'Daniel Wong',
    'Sharifah Aini', 'Yeoh Teik Hong', 'Mariam Abdul Latif', 'Gan Siew Ping', 'Zainal Abidin'];

  -- address pools per branch (index = branch number 1..5)
  addr_sha text[] := array['No. 12, Jalan Sejuk 7/3, Seksyen 7, 40000 Shah Alam, Selangor',
                           'No. 45, Jalan Kristal 7/62, Seksyen 7, 40000 Shah Alam, Selangor',
                           '8, Jalan Plumbum N7/N, Seksyen 7, 40000 Shah Alam, Selangor',
                           '23, Jalan Setia Prima S U13/S, Setia Alam, 40170 Shah Alam, Selangor',
                           'Lot 5, Jalan Pelukis U1/46, Glenmarie, 40150 Shah Alam, Selangor'];
  addr_pj  text[] := array['17, Jalan SS 2/24, SS2, 47300 Petaling Jaya, Selangor',
                           '3, Jalan 14/22, Seksyen 14, 46100 Petaling Jaya, Selangor',
                           'B-12-3, Pangsapuri Damansara Jaya, Jalan SS 22/19, 47400 Petaling Jaya',
                           '29, Jalan PJU 1/41, Dataran Prima, 47301 Petaling Jaya, Selangor',
                           '6, Jalan Universiti, Seksyen 12, 46200 Petaling Jaya, Selangor'];
  addr_chr text[] := array['21, Jalan Cheras Hartamas 3, 43200 Cheras, Kuala Lumpur',
                           'A-5-7, Residensi Taman Connaught, 56000 Cheras, Kuala Lumpur',
                           '88, Jalan Midah 2, Taman Midah, 56000 Kuala Lumpur',
                           '14, Jalan Kaskas, Taman Cheras, 56100 Kuala Lumpur',
                           '2, Jalan Manis 4, Taman Segar, 56100 Cheras, Kuala Lumpur'];
  addr_jhb text[] := array['10, Jalan Harimau Tarum, Taman Abad, 80250 Johor Bahru, Johor',
                           '33, Jalan Molek 2/4, Taman Molek, 81100 Johor Bahru, Johor',
                           '7, Jalan Perling 12, Taman Perling, 81200 Johor Bahru, Johor',
                           '55, Jalan Austin Heights 3/2, 81100 Johor Bahru, Johor',
                           '19, Jalan Sutera Tanjung 8/2, Taman Sutera Utama, 81300 Skudai, Johor'];
  addr_png text[] := array['26, Lebuh Armenian, 10200 George Town, Pulau Pinang',
                           '4-12-1, Jalan Tanjung Tokong, 10470 Tanjung Tokong, Pulau Pinang',
                           '15, Jalan Burma, 10050 George Town, Pulau Pinang',
                           '71, Lintang Sungai Pinang, 11600 Jelutong, Pulau Pinang',
                           '9, Jalan Bukit Jambul, 11900 Bayan Lepas, Pulau Pinang'];

  r            record;
  i            int := 0;
  v_tech       public.technicians;
  v_branch     uuid;
  v_addr       text;
  v_status     public.order_status;
  v_completed  timestamptz;
  v_started    timestamptz;
  v_scheduled  timestamptz;
  v_created    timestamptz;
  v_assigned   timestamptz;
  v_reviewed   timestamptz;
  v_closed     timestamptz;
  v_problem    text;
  v_work       text;
  v_order_id   uuid;
  v_order_no   text;
  v_seq        int := 100;
  v_final      numeric;
  v_ph         int;
  k            int;
begin
  perform set_config('sejuk.seeding', 'on', true);

  -- Spec: n, tech (null = unassigned), status, week (-3..0 past/this week, 1 = future),
  --       dow (0=Mon..6; -1 = "today"), hour (MYT), service, quoted, extra,
  --       reschedules, photos, flags ('flag' review flag, 'short' 10-min job)
  create temp table seed_spec (
    n int, tech text, status public.order_status, wk int, dow int, hr int,
    svc public.service_type, quoted numeric, extra numeric, resched int, photos int, flags text
  ) on commit drop;

  insert into seed_spec values
    -- ---- 3 weeks ago: 10 closed
    ( 1,'Ali',     'closed',  -3,0,10,'cleaning',     120,  0,0,2,null),
    ( 2,'John',    'closed',  -3,0,14,'repair',       250, 80,0,3,null),
    ( 3,'Bala',    'closed',  -3,1,11,'gas_refill',   150,  0,0,2,null),
    ( 4,'Yusoff',  'closed',  -3,2, 9,'installation', 650,120,0,4,null),
    ( 5,'Mei Ling','closed',  -3,2,15,'cleaning',     100,  0,0,2,null),
    ( 6,'Hafiz',   'closed',  -3,3,10,'inspection',    60,  0,0,1,null),
    ( 7,'Kumar',   'closed',  -3,3,16,'repair',       200, 50,0,3,null),
    ( 8,'Farid',   'closed',  -3,4,11,'dismantle',    150,  0,0,2,null),
    ( 9,'Ali',     'closed',  -3,4,15,'cleaning',     120, 30,0,2,null),
    (10,'John',    'closed',  -3,5,10,'gas_refill',   160,  0,0,2,null),
    -- ---- 2 weeks ago: 10 closed
    (11,'Ali',     'closed',  -2,0, 9,'repair',       280,  0,0,3,null),
    (12,'John',    'closed',  -2,0,13,'cleaning',     100,  0,0,2,null),
    (13,'Bala',    'closed',  -2,1,10,'cleaning',     120,  0,0,2,null),
    (14,'Yusoff',  'closed',  -2,1,15,'gas_refill',   150, 40,0,2,null),
    (15,'Mei Ling','closed',  -2,2,11,'installation', 800,150,0,5,null),
    (16,'Hafiz',   'closed',  -2,3, 9,'cleaning',     100,  0,0,2,null),
    (17,'Kumar',   'closed',  -2,3,14,'inspection',    80,  0,0,1,null),
    (18,'Farid',   'closed',  -2,4,10,'repair',       220, 60,1,3,null),
    (19,'Bala',    'closed',  -2,4,16,'repair',       300,  0,0,3,null),
    (20,'Yusoff',  'closed',  -2,5,10,'cleaning',     120,  0,0,2,null),
    -- ---- last week: Ali x3 (brief example), 7 closed + 3 reviewed
    (21,'Ali',     'closed',  -1,0,10,'cleaning',     120,  0,0,2,null),
    (22,'Ali',     'closed',  -1,2,14,'repair',       250, 90,0,3,null),
    (23,'Ali',     'reviewed',-1,4,11,'gas_refill',   150,  0,0,2,null),
    (24,'John',    'closed',  -1,1, 9,'installation', 700,  0,0,4,null),
    (25,'Bala',    'closed',  -1,1,15,'cleaning',     100,  0,1,2,null),
    (26,'Yusoff',  'closed',  -1,2,10,'repair',       180, 40,0,3,null),
    (27,'Mei Ling','reviewed',-1,3,13,'cleaning',     120,  0,0,2,null),
    (28,'Hafiz',   'closed',  -1,3,16,'dismantle',    120,  0,0,2,null),
    (29,'Kumar',   'reviewed',-1,4,10,'gas_refill',   160,  0,0,2,null),
    (30,'Farid',   'closed',  -1,5,11,'cleaning',     100,  0,0,2,null),
    -- ---- this week: 18 completed (Bala 9)
    (31,'Bala',    'closed',   0,0, 9,'cleaning',     120,  0,0,2,null),
    (32,'Bala',    'closed',   0,0,13,'cleaning',     100,  0,0,2,null),
    (33,'Bala',    'reviewed', 0,0,16,'repair',       250, 70,1,3,null),
    (34,'Bala',    'reviewed', 0,1,10,'gas_refill',   150,  0,0,2,null),
    (35,'Bala',    'reviewed', 0,1,14,'cleaning',     120,  0,0,2,null),
    (36,'Bala',    'job_done', 0,2, 9,'inspection',    60,  0,0,1,null),
    (37,'Bala',    'job_done', 0,2,15,'cleaning',     100, 20,0,2,null),
    (38,'Bala',    'job_done',-0,-1,10,'repair',      200, 30,0,3,null),   -- today
    (39,'Bala',    'job_done',-0,-1,18,'cleaning',    120,  0,0,2,null),   -- today
    (40,'Ali',     'reviewed', 0,1, 9,'installation', 750,  0,0,4,null),
    (41,'Ali',     'job_done', 0,2,11,'cleaning',     120,  0,0,2,null),
    (42,'John',    'closed',   0,0,11,'gas_refill',   150,  0,0,2,null),
    (43,'John',    'job_done', 0,2,13,'repair',       150,650,0,3,null),   -- over-quoted 5.3x
    (44,'Yusoff',  'closed',   0,0,14,'cleaning',     100,  0,0,2,null),
    (45,'Yusoff',  'job_done', 0,2,10,'repair',       220, 50,0,0,null),   -- no photos
    (46,'Mei Ling','closed',   0,1,11,'inspection',    80,  0,0,1,null),
    (47,'Hafiz',   'reviewed', 0,1,15,'repair',       180,120,0,2,'flag'),
    (48,'Kumar',   'job_done', 0,2,16,'cleaning',     100,  0,0,1,'short'), -- 10-minute job
    -- ---- in progress (started earlier today-ish)
    (49,'Bala',    'in_progress',0,0,0,'installation',680,  0,0,0,null),
    (50,'Farid',   'in_progress',0,0,0,'repair',      240,  0,1,0,null),
    (51,'Hafiz',   'in_progress',0,0,0,'gas_refill',  150,  0,0,0,null),
    -- ---- assigned, scheduled in the next days
    (52,'Bala',    'assigned', 1,0,10,'cleaning',     120,  0,2,0,null),
    (53,'Bala',    'assigned', 1,1,14,'repair',       260,  0,0,0,null),
    (54,'Ali',     'assigned', 1,0,15,'gas_refill',   150,  0,0,0,null),
    (55,'Farid',   'assigned', 1,2, 9,'installation', 900,  0,1,0,null),
    (56,'Kumar',   'assigned', 1,1,11,'cleaning',     100,  0,0,0,null),
    -- ---- new, unassigned
    (57,null,      'new',      1,1,10,'cleaning',     120,  0,0,0,'b1'),
    (58,null,      'new',      1,2,14,'repair',         0,  0,0,0,'b3'),
    (59,null,      'new',      1,3, 9,'installation', 850,  0,0,0,'b4'),
    (60,null,      'new',      1,2,11,'inspection',    60,  0,0,0,'b5');

  create temp table seed_orders (
    n int, order_id uuid, tech_id uuid, branch_id uuid, status public.order_status,
    created_at timestamptz, assigned_at timestamptz, scheduled_at timestamptz,
    started_at timestamptz, completed_at timestamptz, reviewed_at timestamptz, closed_at timestamptz
  ) on commit drop;

  -- Pass 1: compute timeline per order
  for r in select * from seed_spec order by n loop
    v_tech := null;
    select * into v_tech from public.technicians where name = r.tech;
    v_branch := coalesce(v_tech.branch_id,
                         ('b0000000-0000-4000-8000-00000000000' || substr(r.flags, 2, 1))::uuid);
    v_completed := null; v_started := null; v_reviewed := null; v_closed := null; v_assigned := null;

    if r.status in ('job_done', 'reviewed', 'closed') then
      if r.dow = -1 then
        -- earlier today, always in the past
        v_completed := v_today + (v_now - v_today) * (r.hr / 24.0);
      else
        v_completed := v_week_start + make_interval(weeks => r.wk, days => r.dow, hours => r.hr, mins => (r.n * 7) % 50);
        if r.wk = 0 and v_completed > v_now - interval '1 hour' then
          -- this-week slot not reached yet: compress into the elapsed part of the week
          v_completed := v_week_start + (v_now - v_week_start) * ((r.dow * 24 + r.hr) / 168.0);
        end if;
      end if;
      v_started   := v_completed - case when r.flags = 'short' then interval '10 minutes'
                                        else make_interval(mins => 60 + (r.n * 13) % 90) end;
      v_scheduled := v_started - interval '15 minutes';
      v_created   := v_scheduled - make_interval(days => 1 + r.n % 3, hours => 3);
      v_assigned  := v_created + interval '40 minutes';
      if r.status in ('reviewed', 'closed') then
        v_reviewed := least(v_completed + interval '20 hours', v_completed + (v_now - v_completed) * 0.4);
      end if;
      if r.status = 'closed' then
        v_closed := least(v_reviewed + interval '20 hours', v_reviewed + (v_now - v_reviewed) * 0.5);
      end if;
    elsif r.status = 'in_progress' then
      v_started   := v_now - make_interval(mins => 30 + (r.n % 3) * 25);
      v_scheduled := v_started - interval '10 minutes';
      v_created   := v_scheduled - interval '2 days';
      v_assigned  := v_created + interval '1 hour';
    elsif r.status = 'assigned' then
      v_scheduled := v_today + make_interval(days => 1 + r.dow, hours => r.hr);
      v_created   := v_now - make_interval(days => 1 + r.n % 3, hours => r.n % 5);
      v_assigned  := v_created + interval '30 minutes';
    else -- new
      v_scheduled := v_today + make_interval(days => 1 + r.dow, hours => r.hr);
      v_created   := v_now - make_interval(hours => 1 + (r.n % 4) * 3);
    end if;

    insert into seed_orders values (
      r.n, ('c0000000-0000-4000-8000-0000000000' || lpad(r.n::text, 2, '0'))::uuid,
      v_tech.id, v_branch, r.status, v_created, v_assigned, v_scheduled,
      v_started, v_completed, v_reviewed, v_closed);
  end loop;

  -- Pass 2: insert in chronological order so order numbers increase with time
  for r in
    select so.*, ss.tech, ss.svc, ss.quoted, ss.extra, ss.resched, ss.photos, ss.flags
      from seed_orders so join seed_spec ss using (n)
     order by so.created_at, so.n
  loop
    v_seq := v_seq + 1;
    v_order_id := r.order_id;
    v_order_no := 'SJK-' || to_char(r.created_at at time zone tz, 'YYYY') || '-' || lpad(v_seq::text, 6, '0');
    v_addr := case r.branch_id
      when 'b0000000-0000-4000-8000-000000000001' then addr_sha[1 + r.n % 5]
      when 'b0000000-0000-4000-8000-000000000002' then addr_pj [1 + r.n % 5]
      when 'b0000000-0000-4000-8000-000000000003' then addr_chr[1 + r.n % 5]
      when 'b0000000-0000-4000-8000-000000000004' then addr_jhb[1 + r.n % 5]
      else addr_png[1 + r.n % 5] end;
    v_problem := case r.svc
      when 'cleaning'     then (array['Aircond not cold, last service 8 months ago', 'Water dripping from indoor unit', 'Bad smell when aircond switched on', 'Routine 6-monthly chemical wash, 2 units'])[1 + r.n % 4]
      when 'repair'       then (array['Indoor unit blinking, not cooling', 'Compressor not starting, outdoor fan runs', 'Remote not responding, unit beeps', 'Loud rattling noise from outdoor unit'])[1 + r.n % 4]
      when 'gas_refill'   then (array['Cooling weak, suspect low gas (R32)', 'Ice forming on pipes, cooling poor', 'Top up R410A, 1.5hp unit'])[1 + r.n % 3]
      when 'installation' then (array['Install new 1.0hp inverter, bedroom', 'Install 2 units 1.5hp, living + master bedroom', 'Install cassette unit for shop lot'])[1 + r.n % 3]
      when 'inspection'   then (array['Pre-purchase inspection, 3 units', 'Check power trip when aircond on'])[1 + r.n % 2]
      else                     (array['Dismantle 2 units for house move', 'Dismantle old unit, customer keeps it'])[1 + r.n % 2]
    end;

    insert into public.orders (
      id, order_no, customer_name, customer_phone, address, problem_description, service_type,
      quoted_price, assigned_technician_id, branch_id, admin_notes, status, scheduled_at,
      assigned_at, started_at, completed_at, reviewed_at, closed_at, review_flagged, review_note,
      created_by, created_at, updated_at)
    values (
      v_order_id, v_order_no, names[r.n], '60123456' || lpad((100 + r.n)::text, 3, '0'), v_addr, v_problem, r.svc,
      r.quoted, r.tech_id, r.branch_id,
      case when r.n % 6 = 0 then 'Customer prefers morning slot. Call before arriving.'
           when r.n % 7 = 0 then 'Condo - register at guardhouse, bring IC.' end,
      r.status, r.scheduled_at, r.assigned_at, r.started_at, r.completed_at, r.reviewed_at, r.closed_at,
      r.flags is not distinct from 'flag',
      case when r.flags = 'flag' then 'Extra charge RM120 for capacitor not itemised - ask tech for receipt.' end,
      admin_name, r.created_at,
      coalesce(r.closed_at, r.reviewed_at, r.completed_at, r.started_at, r.assigned_at, r.created_at));

    -- create
    insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
    values (v_order_id, 'admin', admin_name, 'create', null, 'new',
            jsonb_build_object('order_no', v_order_no, 'quoted_price', r.quoted), r.created_at);

    -- assign
    if r.tech_id is not null then
      insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
      values (v_order_id, 'admin', admin_name, 'assign', 'new', 'assigned',
              jsonb_build_object('technician_id', r.tech_id, 'previous_technician_id', null), r.assigned_at);
      perform public.enqueue_assigned_notification(v_order_id);
      update public.notifications set created_at = r.assigned_at, status = 'sent', sent_at = r.assigned_at
       where order_id = v_order_id and event = 'assigned';
    end if;

    -- reschedules: k-th reschedule moved the date by one day each time
    for k in 1 .. r.resched loop
      insert into public.reschedules (order_id, reason, old_at, new_at, actor_name, at)
      values (v_order_id,
              (array['Customer not home, requested another day', 'Technician running late on previous job', 'Waiting for spare part (capacitor)', 'Heavy rain, outdoor unit unsafe to access'])[1 + (r.n + k) % 4],
              r.scheduled_at - make_interval(days => r.resched - k + 1),
              r.scheduled_at - make_interval(days => r.resched - k),
              admin_name,
              least(coalesce(r.assigned_at, r.created_at) + make_interval(hours => 2 * k), v_now - make_interval(mins => 10 * k)));
      insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
      values (v_order_id, 'admin', admin_name, 'reschedule', 'assigned', 'assigned',
              jsonb_build_object('old_at', r.scheduled_at - make_interval(days => r.resched - k + 1),
                                 'new_at', r.scheduled_at - make_interval(days => r.resched - k)),
              least(coalesce(r.assigned_at, r.created_at) + make_interval(hours => 2 * k), v_now - make_interval(mins => 10 * k)));
    end loop;

    -- start
    if r.started_at is not null then
      insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
      values (v_order_id, 'technician', r.tech, 'start', 'assigned', 'in_progress', '{}'::jsonb, r.started_at);
    end if;

    -- complete: report, attachments, payment, notifications
    if r.completed_at is not null then
      v_work := case r.svc
        when 'cleaning'     then 'Chemical wash indoor + outdoor unit, cleaned filters and drainage pipe. Tested cooling 16°C at grille.'
        when 'repair'       then 'Diagnosed fault, replaced run capacitor and cleaned PCB contacts. Unit tested OK for 20 minutes.'
        when 'gas_refill'   then 'Leak test passed, topped up refrigerant to spec pressure. Cooling restored.'
        when 'installation' then 'Installed unit with 10ft copper piping, bracket and trunking. Vacuumed system, tested OK.'
        when 'inspection'   then 'Inspected units, checked amps and pressure. Report given to customer.'
        else                     'Dismantled unit, capped pipes and recovered refrigerant. Area cleaned.'
      end;
      insert into public.service_reports (order_id, technician_id, work_done, quoted_price, extra_charges, remarks, completed_at, created_at)
      values (v_order_id, r.tech_id, v_work, r.quoted, r.extra,
              case when r.extra >= 500 then 'Compressor replaced (customer agreed on site). Old compressor returned to customer.'
                   when r.extra > 0 then 'Extra parts used, customer informed before work.' end,
              r.completed_at, r.completed_at)
      returning final_amount into v_final;

      for v_ph in 1 .. r.photos loop
        insert into public.attachments (order_id, kind, storage_path, mime, size_bytes, created_by, created_at)
        values (v_order_id, 'photo', 'seed/' || v_order_no || '/photo-' || v_ph || '.jpg', 'image/jpeg',
                350000 + v_ph * 41000, r.tech, r.completed_at - interval '2 minutes');
      end loop;
      if r.svc = 'inspection' then
        insert into public.attachments (order_id, kind, storage_path, mime, size_bytes, created_by, created_at)
        values (v_order_id, 'pdf', 'seed/' || v_order_no || '/inspection-report.pdf', 'application/pdf',
                220000, r.tech, r.completed_at - interval '1 minute');
      end if;

      if r.status in ('reviewed', 'closed') or r.n % 2 = 0 then
        insert into public.payments (order_id, amount, method, received_by, received_at)
        values (v_order_id, v_final,
                (array['cash', 'transfer', 'ewallet', 'card']::public.payment_method[])[1 + r.n % 4],
                r.tech, r.completed_at);
      end if;

      insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
      values (v_order_id, 'technician', r.tech, 'complete', 'in_progress', 'job_done',
              jsonb_build_object('extra_charges', r.extra, 'final_amount', v_final,
                                 'attachments', r.photos + case when r.svc = 'inspection' then 1 else 0 end),
              r.completed_at);

      perform public.enqueue_job_done_notifications(v_order_id);
      update public.notifications
         set created_at = r.completed_at,
             status = case when r.status = 'job_done' then 'pending'::public.notification_status else 'sent' end,
             sent_at = case when r.status = 'job_done' then null else r.completed_at + interval '5 minutes' end
       where order_id = v_order_id and event = 'job_done';
    end if;

    if r.reviewed_at is not null then
      insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
      values (v_order_id, 'manager', mgr_name, 'review', 'job_done', 'reviewed',
              case when r.flags = 'flag'
                   then jsonb_build_object('flagged', true, 'note', 'Extra charge RM120 for capacitor not itemised - ask tech for receipt.')
                   else jsonb_build_object('flagged', false) end,
              r.reviewed_at);
    end if;
    if r.closed_at is not null then
      insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload, at)
      values (v_order_id, 'manager', mgr_name, 'close', 'reviewed', 'closed', '{}'::jsonb, r.closed_at);
    end if;
  end loop;

  -- Live orders continue numbering after the seed.
  perform setval('public.order_no_seq', v_seq, true);
  perform set_config('sejuk.seeding', 'off', true);
end
$seed$;
