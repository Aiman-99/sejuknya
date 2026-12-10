// WhatsApp message templates + wa.me deep links.
//
// The DB is the source of truth: supabase/migrations/0005_notifications.sql
// writes the real messages (wa_tpl_* functions) into public.notifications from
// a trigger. These pure functions mirror that SQL 1:1 so the UI can preview a
// message and tests can pin the wording. If you change one, change both.
//
// Sending goes through a provider interface (sendWhatsApp). The default
// provider is the deep link (no API account needed); see docs/decisions.md
// "WhatsApp provider interface" for how WhatsApp Cloud API / Twilio plug in.
import { formatMyt } from './dates';
import { formatRM, type Sen } from './money';
import { normalizeMyPhone } from './phone';
import { SERVICE_TYPE_LABEL, type ServiceType } from '../types/domain';

// ---------------------------------------------------------------------------
// Formatting (mirrors fmt_my_phone / fmt_service_type / fmt_rm in SQL)
// ---------------------------------------------------------------------------

/** "60123456789" -> "+60 12-345 6789"; other digits -> "+<digits>"; empty -> "-". */
export function waPhoneText(phone: string | null | undefined): string {
  const d = (phone ?? '').replace(/\D/g, '');
  const m = /^60(1\d)(\d{3,4})(\d{4})$/.exec(d);
  if (m) return `+60 ${m[1]}-${m[2]} ${m[3]}`;
  return d === '' ? '-' : `+${d}`;
}

export function serviceTypeText(t: ServiceType | string): string {
  if (t in SERVICE_TYPE_LABEL) return SERVICE_TYPE_LABEL[t as ServiceType];
  const s = t.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const orDash = (s: string | null | undefined): string => (s && s.trim() !== '' ? s.trim() : '-');
const orThere = (s: string | null | undefined): string => (s && s.trim() !== '' ? s.trim() : 'there');

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export interface CustomerJobDoneInput {
  customerName: string;
  orderNo: string;
  technicianName: string | null;
  completedAt: string | Date;
}

/** The brief's Module 3 template, verbatim. Time in MYT, e.g. "10 Dec 2026, 3:45 PM". */
export function customerJobDoneMessage(i: CustomerJobDoneInput): string {
  return (
    `Hi ${orThere(i.customerName)},\n` +
    `Job ${i.orderNo} has been completed by Technician ${orDash(i.technicianName)} at ${formatMyt(i.completedAt)}.\n` +
    'Please check and leave feedback.\n' +
    'Thank you!'
  );
}

export interface TechnicianAssignedInput {
  technicianName: string;
  orderNo: string;
  customerName: string;
  customerPhone: string;
  address: string;
  serviceType: ServiceType;
  scheduledAt: string | Date | null;
  problem?: string | null;
  notes?: string | null;
}

export function technicianAssignedMessage(i: TechnicianAssignedInput): string {
  const lines = [
    `Hi ${orThere(i.technicianName)}, you have a new job.`,
    `Order: ${i.orderNo}`,
    `Customer: ${i.customerName || '-'}`,
    `Phone: ${waPhoneText(i.customerPhone)}`,
    `Address: ${i.address || '-'}`,
    `Service: ${serviceTypeText(i.serviceType)}`,
    `Schedule: ${i.scheduledAt ? formatMyt(i.scheduledAt) : 'To be confirmed'}`,
  ];
  if (i.problem?.trim()) lines.push(`Problem: ${i.problem.trim()}`);
  if (i.notes?.trim()) lines.push(`Notes: ${i.notes.trim()}`);
  lines.push('Please open Sejuknya > My jobs to start. Thank you!');
  return lines.join('\n');
}

export interface ManagerJobDoneInput {
  orderNo: string;
  technicianName: string | null;
  customerName: string;
  serviceType: ServiceType;
  completedAt: string | Date;
  quotedSen: Sen;
  finalSen: Sen;
  photoCount: number;
}

export type ManagerFlag = 'over_quote' | 'no_photos';

export const MANAGER_FLAG_TEXT: Readonly<Record<ManagerFlag, string>> = {
  over_quote: 'Final amount is more than 1.5x the quoted price',
  no_photos: 'No photos uploaded',
};

/** Supervisor rules: final > 1.5x quoted, or no photos. Integer maths only. */
export function managerFlags(quotedSen: Sen, finalSen: Sen, photoCount: number): ManagerFlag[] {
  const flags: ManagerFlag[] = [];
  if (finalSen * 2 > quotedSen * 3) flags.push('over_quote');
  if (photoCount <= 0) flags.push('no_photos');
  return flags;
}

export function managerJobDoneMessage(i: ManagerJobDoneInput): string {
  const extra = i.finalSen - i.quotedSen;
  const flags = managerFlags(i.quotedSen, i.finalSen, i.photoCount);
  const lines = [
    `[Sejuknya] Job completed: ${i.orderNo}`,
    `Technician: ${orDash(i.technicianName)}`,
    `Customer: ${i.customerName || '-'}`,
    `Service: ${serviceTypeText(i.serviceType)}`,
    `Completed: ${formatMyt(i.completedAt)}`,
    `Quoted: ${formatRM(i.quotedSen)}`,
    `Final: ${formatRM(i.finalSen)}${extra > 0 ? ` (+${formatRM(extra)} extra)` : ''}`,
    `Photos: ${Math.max(0, i.photoCount)}`,
  ];
  if (flags.length === 0) lines.push('Flags: none');
  else lines.push('Flags:', ...flags.map((f) => `- ${MANAGER_FLAG_TEXT[f]}`));
  lines.push('Please review in Sejuknya.');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Deep link (mirrors url_encode + wa_link in SQL)
// ---------------------------------------------------------------------------

/** RFC 3986 percent-encoding: only A-Z a-z 0-9 - . _ ~ stay literal (same as SQL url_encode). */
export function rfc3986Encode(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * https://wa.me/<msisdn>?text=<encoded>. MY numbers in any format are normalised
 * to 60…; anything else keeps its digits. null when there are no digits.
 */
export function waLink(phone: string | null | undefined, text: string): string | null {
  const raw = phone ?? '';
  const digits = normalizeMyPhone(raw) ?? raw.replace(/\D/g, '');
  if (digits === '') return null;
  return `https://wa.me/${digits}?text=${rfc3986Encode(text)}`;
}

// ---------------------------------------------------------------------------
// Provider interface
// ---------------------------------------------------------------------------

export interface WhatsAppMessage {
  /** Recipient phone, any MY format. */
  to: string;
  text: string;
  /** public.notifications.id, so a server provider can update the log row. */
  notificationId?: string;
}

export type WhatsAppSendResult =
  /** Deep link: a human must tap the link; nothing has been sent yet. */
  | { kind: 'link'; link: string }
  /** API provider accepted the message. */
  | { kind: 'sent'; providerMessageId: string }
  | { kind: 'failed'; error: string };

export interface WhatsAppProvider {
  readonly name: string;
  send(message: WhatsAppMessage): Promise<WhatsAppSendResult>;
}

/** Default: build the wa.me link. The UI renders it as a real <a> the user taps. */
export const deepLinkProvider: WhatsAppProvider = {
  name: 'wa.me deep link',
  send(message) {
    const link = waLink(message.to, message.text);
    return Promise.resolve(link ? { kind: 'link', link } : { kind: 'failed', error: 'No valid phone number' });
  },
};

let provider: WhatsAppProvider = deepLinkProvider;

/** Swap the provider (e.g. one that POSTs to /api/notify for Cloud API / Twilio). */
export function setWhatsAppProvider(p: WhatsAppProvider): void {
  provider = p;
}

export function getWhatsAppProvider(): WhatsAppProvider {
  return provider;
}

export function sendWhatsApp(message: WhatsAppMessage): Promise<WhatsAppSendResult> {
  return provider.send(message);
}
