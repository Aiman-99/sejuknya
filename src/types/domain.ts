// Shared domain types for Sejuknya. Mirrors supabase/migrations/0001–0004.
// Owner: sejuk-architect. Change the SQL first, then this file.
//
// Conventions
//   * Timestamps are ISO-8601 strings (timestamptz, UTC) as returned by PostgREST.
//   * DB money (numeric(10,2)) arrives as `DbMoney` (number or string); convert
//     with toSen() from src/lib/money.ts and keep integer sen in app code.

export const ORDER_STATUSES = ['new', 'assigned', 'in_progress', 'job_done', 'reviewed', 'closed'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const SERVICE_TYPES = ['installation', 'cleaning', 'repair', 'gas_refill', 'inspection', 'dismantle'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const ATTACHMENT_KINDS = ['photo', 'video', 'pdf', 'receipt'] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export const PAYMENT_METHODS = ['cash', 'transfer', 'card', 'ewallet'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ACTOR_ROLES = ['admin', 'technician', 'manager'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];

export type NotificationAudience = 'technician' | 'customer' | 'manager';
export type NotificationStatus = 'pending' | 'sent' | 'failed';
export type NotificationEvent = 'assigned' | 'job_done';

/** Max photo/video/pdf attachments per job (receipts excluded). Enforced in DB. */
export const MAX_ATTACHMENTS = 6;
export const STORAGE_BUCKET = 'job-attachments';
/** Upload path convention inside the bucket. */
export const attachmentPath = (orderId: string, fileName: string): string => `orders/${orderId}/${fileName}`;

export type Uuid = string;
export type IsoTimestamp = string;
/** numeric(10,2) as returned by PostgREST/PGlite. Never do float math on it. */
export type DbMoney = number | string;

export const SERVICE_TYPE_LABEL: Readonly<Record<ServiceType, string>> = {
  installation: 'Installation',
  cleaning: 'Cleaning',
  repair: 'Repair',
  gas_refill: 'Gas refill',
  inspection: 'Inspection',
  dismantle: 'Dismantle',
};

export const PAYMENT_METHOD_LABEL: Readonly<Record<PaymentMethod, string>> = {
  cash: 'Cash',
  transfer: 'Bank transfer',
  card: 'Card',
  ewallet: 'E-wallet',
};

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------
export interface Branch {
  id: Uuid;
  code: string;
  name: string;
  city: string;
  created_at: IsoTimestamp;
}

export interface Technician {
  id: Uuid;
  name: string;
  phone: string; // MSISDN digits, e.g. 60123456001
  branch_id: Uuid;
  active: boolean;
  created_at: IsoTimestamp;
}

export interface Order {
  id: Uuid;
  order_no: string; // SJK-2026-000123
  customer_name: string;
  customer_phone: string;
  address: string;
  problem_description: string;
  service_type: ServiceType;
  quoted_price: DbMoney;
  assigned_technician_id: Uuid | null;
  branch_id: Uuid;
  admin_notes: string | null;
  status: OrderStatus;
  scheduled_at: IsoTimestamp | null;
  assigned_at: IsoTimestamp | null;
  started_at: IsoTimestamp | null;
  completed_at: IsoTimestamp | null;
  reviewed_at: IsoTimestamp | null;
  closed_at: IsoTimestamp | null;
  review_flagged: boolean;
  review_note: string | null;
  created_by: string;
  created_at: IsoTimestamp;
  updated_at: IsoTimestamp;
}

export interface ServiceReport {
  order_id: Uuid;
  technician_id: Uuid;
  work_done: string;
  quoted_price: DbMoney; // snapshot at completion
  extra_charges: DbMoney;
  final_amount: DbMoney; // generated: quoted_price + extra_charges
  remarks: string | null;
  completed_at: IsoTimestamp;
  created_at: IsoTimestamp;
}

export interface Attachment {
  id: Uuid;
  order_id: Uuid;
  kind: AttachmentKind;
  storage_path: string;
  mime: string | null;
  size_bytes: number | null;
  created_by: string | null;
  created_at: IsoTimestamp;
}

export interface Payment {
  id: Uuid;
  order_id: Uuid;
  amount: DbMoney;
  method: PaymentMethod;
  receipt_attachment_id: Uuid | null;
  received_by: string | null;
  received_at: IsoTimestamp;
}

export type OrderEventAction =
  | 'create' | 'assign' | 'reassign' | 'start' | 'complete' | 'review' | 'close'
  | 'reschedule' | 'attach' | 'payment';

export interface OrderEvent {
  id: number;
  order_id: Uuid;
  actor_role: ActorRole;
  actor_name: string;
  action: OrderEventAction;
  from_status: OrderStatus | null;
  to_status: OrderStatus | null;
  payload: Record<string, unknown>;
  at: IsoTimestamp;
}

export interface Notification {
  id: Uuid;
  order_id: Uuid;
  event: NotificationEvent;
  channel: 'whatsapp';
  audience: NotificationAudience;
  recipient_name: string | null;
  recipient_phone: string | null;
  message: string;
  deep_link: string | null;
  status: NotificationStatus;
  sent_at: IsoTimestamp | null;
  created_at: IsoTimestamp;
}

export interface Reschedule {
  id: Uuid;
  order_id: Uuid;
  reason: string;
  old_at: IsoTimestamp | null;
  new_at: IsoTimestamp;
  actor_name: string | null;
  at: IsoTimestamp;
}

export interface StatusTransitionRow {
  from_status: OrderStatus;
  to_status: OrderStatus;
  allowed_role: ActorRole;
  requires_assignee: boolean;
  action: OrderEventAction;
}

// ---------------------------------------------------------------------------
// Read models (0004_read_models.sql)
// ---------------------------------------------------------------------------
/** Row of view v_jobs; also what list_jobs returns. */
export interface JobRow {
  order_id: Uuid;
  order_no: string;
  status: OrderStatus;
  service_type: ServiceType;
  customer_name: string;
  customer_phone: string;
  address: string;
  problem_description: string;
  branch_id: Uuid;
  branch_name: string;
  technician_id: Uuid | null;
  technician_name: string | null;
  quoted_price: DbMoney;
  extra_charges: DbMoney | null;
  final_amount: DbMoney | null;
  scheduled_at: IsoTimestamp | null;
  created_at: IsoTimestamp;
  assigned_at: IsoTimestamp | null;
  started_at: IsoTimestamp | null;
  completed_at: IsoTimestamp | null;
  reviewed_at: IsoTimestamp | null;
  closed_at: IsoTimestamp | null;
  review_flagged: boolean;
  duration_minutes: number | null;
  reschedule_count: number;
  photo_count: number;
  attachment_count: number;
}

export type DateField = 'completed' | 'scheduled' | 'created';
export type CountGroupBy = 'technician' | 'status' | 'service_type' | 'branch' | 'day' | 'week';

export interface ListJobsArgs {
  p_from?: IsoTimestamp | null;
  p_to?: IsoTimestamp | null;
  p_technician?: string | null; // name (case-insensitive) or id
  p_status?: OrderStatus[] | null;
  p_service_type?: ServiceType | null;
  p_date_field?: DateField; // default 'completed'
  p_branch_id?: Uuid | null;
  p_limit?: number; // default 50, max 200
}

export interface CountJobsArgs {
  p_from?: IsoTimestamp | null;
  p_to?: IsoTimestamp | null;
  p_status?: OrderStatus[] | null;
  p_technician?: string | null;
  p_service_type?: ServiceType | null;
  p_date_field?: DateField;
  p_group_by?: CountGroupBy | null;
  p_branch_id?: Uuid | null;
}

export interface CountJobsRow {
  group_key: string; // 'all' when ungrouped; YYYY-MM-DD for day/week (week = Monday)
  job_count: number;
  total_amount: DbMoney;
}

export interface LeaderboardArgs {
  p_from: IsoTimestamp;
  p_to: IsoTimestamp;
  p_branch_id?: Uuid | null;
  p_limit?: number;
}

export interface LeaderboardRow {
  rank: number;
  technician_id: Uuid;
  technician_name: string;
  branch_name: string;
  jobs_completed: number;
  total_amount: DbMoney;
  reschedules: number;
  avg_duration_minutes: number | null;
}

export interface WorkloadArgs {
  p_from: IsoTimestamp;
  p_to: IsoTimestamp;
  p_branch_id?: Uuid | null;
}

export interface WorkloadRow {
  technician_id: Uuid;
  technician_name: string;
  branch_name: string;
  jobs_completed: number;
  open_jobs: number;
  reschedules: number;
  team_avg_completed: DbMoney;
  ratio_vs_avg: DbMoney | null;
  overloaded: boolean;
}

/** get_order(p_order_no) result (null when not found). */
export interface OrderDetail {
  order: JobRow;
  admin_notes: string | null;
  review_note: string | null;
  created_by: string;
  service_report: ServiceReport | null;
  attachments: Attachment[];
  payments: Payment[];
  reschedules: Reschedule[];
  events: OrderEvent[];
  notifications: Notification[];
}

export type RangeLabel =
  | 'today' | 'yesterday' | 'this_week' | 'last_week'
  | 'this_month' | 'last_month' | 'last_7_days' | 'last_30_days';

export interface ResolvedRangeRow {
  label: RangeLabel;
  range_from: IsoTimestamp;
  range_to: IsoTimestamp;
  description: string; // e.g. "30 Nov – 6 Dec 2026"
}

// ---------------------------------------------------------------------------
// Write RPC args (0002_workflow.sql). All return the updated `Order` unless noted.
// ---------------------------------------------------------------------------
export interface CreateOrderArgs {
  p_actor_role: ActorRole;
  p_actor_name: string;
  p_customer_name: string;
  p_customer_phone: string; // any MY format; normalised to 60… in DB
  p_address: string;
  p_service_type: ServiceType;
  p_quoted_price: string | number; // pass fromSen() string
  p_branch_id?: Uuid | null; // required unless p_technician_id given
  p_problem_description?: string;
  p_admin_notes?: string | null;
  p_scheduled_at?: IsoTimestamp | null;
  p_technician_id?: Uuid | null; // assign in the same call
}

export interface AssignTechnicianArgs {
  p_order_id: Uuid;
  p_technician_id: Uuid;
  p_actor_role: ActorRole;
  p_actor_name: string;
  p_scheduled_at?: IsoTimestamp | null;
}

export interface TransitionOrderArgs {
  p_order_id: Uuid;
  p_to_status: OrderStatus;
  p_actor_role: ActorRole;
  p_actor_name: string;
  /** assigned: {technician_id, scheduled_at?}; reviewed: {flagged?, note?} */
  p_payload?: Record<string, unknown>;
}

export interface CompleteJobAttachmentInput {
  storage_path: string;
  kind?: Exclude<AttachmentKind, 'receipt'>; // default 'photo'; 'receipt' is rejected (SJ004)
  mime?: string;
  size_bytes?: number;
}

export interface CompleteJobPaymentInput {
  amount?: string | number; // defaults to final_amount
  method: PaymentMethod;
  receipt_storage_path?: string;
  receipt_mime?: string;
}

export interface CompleteJobArgs {
  p_order_id: Uuid;
  p_actor_name: string; // must be the assigned technician's name
  p_work_done: string;
  p_extra_charges?: string | number;
  p_remarks?: string | null;
  p_attachments?: CompleteJobAttachmentInput[];
  p_payment?: CompleteJobPaymentInput | null;
}

export interface RescheduleOrderArgs {
  p_order_id: Uuid;
  p_new_at: IsoTimestamp;
  p_reason: string;
  p_actor_role: ActorRole;
  p_actor_name: string;
}

/** Returns Attachment. */
export interface AddAttachmentArgs {
  p_order_id: Uuid;
  p_actor_role: ActorRole;
  p_actor_name: string;
  p_storage_path: string;
  p_kind?: Exclude<AttachmentKind, 'receipt'>; // 'receipt' rejected (SJ004) since 0008
  p_mime?: string | null;
  p_size_bytes?: number | null;
}

/** Returns Payment. */
export interface RecordPaymentArgs {
  p_order_id: Uuid;
  p_actor_role: ActorRole;
  p_actor_name: string;
  p_amount: string | number;
  p_method: PaymentMethod;
  /** An existing, unused receipt of this order (one receipt per payment). */
  p_receipt_attachment_id?: Uuid | null;
  /** Or upload path of the receipt (orders/<order_id>/<file>); creates the receipt row. 0008. */
  p_receipt_storage_path?: string | null;
  p_receipt_mime?: string | null;
}

/** Returns Notification. */
export interface MarkNotificationArgs {
  p_notification_id: Uuid;
  p_status?: NotificationStatus; // default 'sent'; 'pending' rejected (SJ004); sent is final
  /** Optional (0008). When given, the DB checks the actor may act on that audience. */
  p_actor_role?: ActorRole | null;
  p_actor_name?: string | null;
}

// ---------------------------------------------------------------------------
// RPC error codes (SQLSTATE in error.code from supabase-js)
// ---------------------------------------------------------------------------
export const RPC_ERROR = {
  SJ001: 'invalid_transition',
  SJ002: 'role_not_allowed',
  SJ003: 'not_assignee',
  SJ004: 'validation_failed',
  SJ005: 'attachment_limit',
  SJ404: 'not_found',
} as const;
export type RpcErrorCode = keyof typeof RPC_ERROR;
export const isRpcErrorCode = (code: unknown): code is RpcErrorCode =>
  typeof code === 'string' && code in RPC_ERROR;
