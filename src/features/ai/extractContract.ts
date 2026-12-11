// Request/response contract for POST /api/ai/extract (Document Understanding:
// job sheet → pre-filled Create Order form). Shared by the browser and the
// server handler. Keep this file dependency-free apart from type imports.
import type { ServiceType } from '../../types/domain';

export const EXTRACT_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type ExtractMime = (typeof EXTRACT_MIME_TYPES)[number];

/** Server cap on the decoded file. */
export const MAX_EXTRACT_BYTES = 4 * 1024 * 1024;
/**
 * Client cap on the file it sends. Vercel rejects request bodies over ~4.5 MB,
 * and base64 adds a third, so 3 MB of file is the most that reliably gets through.
 * Photos are compressed in the browser first, so this mostly limits PDFs.
 */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;

export interface ExtractRequest {
  fileBase64: string;
  mime: ExtractMime;
  fileName?: string;
}

export interface ExtractedFields {
  customer_name: string | null;
  /** Display format "+60 12-345 6789" when it is a valid MY mobile, otherwise as written. */
  customer_phone: string | null;
  address: string | null;
  service_type: ServiceType | null;
  service_details: string | null;
  /** RM as an exact decimal string, e.g. "1200.00". */
  amount: string | null;
  /** Calendar date of the job, YYYY-MM-DD. */
  date: string | null;
  /** 24 h "HH:MM" when the sheet shows an appointment time. */
  time: string | null;
}

export type ExtractField = keyof ExtractedFields;
export type Confidence = 'high' | 'low';

export const EXTRACT_FIELDS: readonly ExtractField[] = [
  'customer_name',
  'customer_phone',
  'address',
  'service_type',
  'service_details',
  'amount',
  'date',
  'time',
];

export interface ExtractResponse {
  fields: ExtractedFields;
  /** Only for fields that have a value. */
  confidence: Partial<Record<ExtractField, Confidence>>;
  /** Anything unreadable, missing or adjusted, for the admin to check. */
  notes: string[];
  model: string;
  latencyMs: number;
}

export interface ExtractErrorResponse {
  error: 'bad_request' | 'too_large' | 'unsupported_type' | 'busy' | 'timeout' | 'unreadable' | 'upstream' | 'not_configured' | 'method_not_allowed';
  message: string;
  retryAfterSec?: number;
}
