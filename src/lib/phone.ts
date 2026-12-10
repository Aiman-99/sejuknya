// Malaysian phone helpers. Mirrors public.normalize_my_phone() in 0002_workflow.sql
// (the DB re-normalises; this is for client validation and wa.me links).
//
//   "012-345 6789"   -> "60123456789"
//   "+60 12-345 6789"-> "60123456789"
//   "123456789"      -> "60123456789"

/** Digits-only MSISDN (60…) or null when the input cannot be a MY number. */
export function normalizeMyPhone(input: string): string | null {
  let d = input.replace(/\D/g, '');
  if (d.startsWith('0')) d = `6${d}`;
  else if (d.startsWith('1')) d = `60${d}`;
  return /^60\d{8,11}$/.test(d) ? d : null;
}

/** Malaysian mobile number: 60 1x + 7–8 more digits (e.g. 012-345 6789, 011-1234 5678). */
export function isMyMobile(input: string): boolean {
  const d = normalizeMyPhone(input);
  return d !== null && /^601\d{8,9}$/.test(d);
}

/** "60123456789" -> "+60 12-345 6789" for display; falls back to the input. */
export function formatMyPhone(msisdn: string): string {
  const d = msisdn.replace(/\D/g, '');
  const m = /^60(1\d)(\d{3,4})(\d{4})$/.exec(d);
  return m ? `+60 ${m[1]}-${m[2]} ${m[3]}` : msisdn;
}
