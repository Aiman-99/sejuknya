import { afterEach, describe, expect, it } from 'vitest';
import {
  customerJobDoneMessage,
  deepLinkProvider,
  managerFlags,
  managerJobDoneMessage,
  rfc3986Encode,
  sendWhatsApp,
  setWhatsAppProvider,
  technicianAssignedMessage,
  waLink,
  waPhoneText,
  type WhatsAppProvider,
} from './whatsapp';

// Expected strings below are the exact output of the SQL wa_tpl_* functions in
// supabase/migrations/0005_notifications.sql (checked in PGlite).

describe('customerJobDoneMessage (brief template)', () => {
  it('matches the brief exactly, time in MYT', () => {
    expect(
      customerJobDoneMessage({
        customerName: 'Ahmad',
        orderNo: 'SJK-2026-000123',
        technicianName: 'Ali',
        completedAt: '2026-12-10T07:45:00Z',
      }),
    ).toBe(
      'Hi Ahmad,\nJob SJK-2026-000123 has been completed by Technician Ali at 10 Dec 2026, 3:45 PM.\nPlease check and leave feedback.\nThank you!',
    );
  });

  it('uses 12 AM/PM edges in MYT', () => {
    const m = customerJobDoneMessage({ customerName: 'A', orderNo: 'X', technicianName: 'B', completedAt: '2026-12-09T16:05:00Z' });
    expect(m).toContain('at 10 Dec 2026, 12:05 AM.');
  });
});

describe('technicianAssignedMessage', () => {
  const base = {
    technicianName: 'Ali',
    orderNo: 'SJK-2026-000156',
    customerName: 'Puspa a/p Velu',
    customerPhone: '60123456154',
    address: 'Lot 5, Jalan Pelukis U1/46, Shah Alam',
    serviceType: 'gas_refill' as const,
    scheduledAt: '2026-12-11T07:00:00Z',
    problem: 'Cooling weak',
    notes: 'Call before arriving.',
  };

  it('lists order, customer, phone, address, service, schedule, problem, notes', () => {
    expect(technicianAssignedMessage(base)).toBe(
      [
        'Hi Ali, you have a new job.',
        'Order: SJK-2026-000156',
        'Customer: Puspa a/p Velu',
        'Phone: +60 12-345 6154',
        'Address: Lot 5, Jalan Pelukis U1/46, Shah Alam',
        'Service: Gas refill',
        'Schedule: 11 Dec 2026, 3:00 PM',
        'Problem: Cooling weak',
        'Notes: Call before arriving.',
        'Please open Sejuknya > My jobs to start. Thank you!',
      ].join('\n'),
    );
  });

  it('omits empty optional lines and handles no schedule', () => {
    const m = technicianAssignedMessage({ ...base, scheduledAt: null, problem: ' ', notes: null });
    expect(m).toContain('Schedule: To be confirmed');
    expect(m).not.toContain('Problem:');
    expect(m).not.toContain('Notes:');
  });
});

describe('managerJobDoneMessage + flags', () => {
  const base = {
    orderNo: 'SJK-2026-000161',
    technicianName: 'Ali',
    customerName: 'Lim',
    serviceType: 'repair' as const,
    completedAt: '2026-12-10T06:40:00Z',
    quotedSen: 10000,
    finalSen: 16000,
    photoCount: 0,
  };

  it('flags over-quote and missing photos', () => {
    expect(managerJobDoneMessage(base)).toBe(
      [
        '[Sejuknya] Job completed: SJK-2026-000161',
        'Technician: Ali',
        'Customer: Lim',
        'Service: Repair',
        'Completed: 10 Dec 2026, 2:40 PM',
        'Quoted: RM 100.00',
        'Final: RM 160.00 (+RM 60.00 extra)',
        'Photos: 0',
        'Flags:',
        '- Final amount is more than 1.5x the quoted price',
        '- No photos uploaded',
        'Please review in Sejuknya.',
      ].join('\n'),
    );
  });

  it('no flags and no extra', () => {
    const m = managerJobDoneMessage({ ...base, finalSen: 10000, photoCount: 3 });
    expect(m).toContain('Final: RM 100.00\n');
    expect(m).toContain('Flags: none');
  });

  it('1.5x exactly is not flagged; above is', () => {
    expect(managerFlags(10000, 15000, 1)).toEqual([]);
    expect(managerFlags(10000, 15001, 1)).toEqual(['over_quote']);
    expect(managerFlags(0, 1, 2)).toEqual(['over_quote']);
  });
});

describe('waLink', () => {
  it('normalises MY numbers and percent-encodes like SQL url_encode', () => {
    expect(waLink('012-345 6789', "Hi Ali, it's done (ok)!\nThanks")).toBe(
      'https://wa.me/60123456789?text=Hi%20Ali%2C%20it%27s%20done%20%28ok%29%21%0AThanks',
    );
  });
  it('encodes UTF-8 (en dash)', () => {
    expect(rfc3986Encode('a – b')).toBe('a%20%E2%80%93%20b');
  });
  it('returns null without digits', () => {
    expect(waLink(null, 'x')).toBeNull();
    expect(waLink('n/a', 'x')).toBeNull();
  });
  it('phone text', () => {
    expect(waPhoneText('601112345678')).toBe('+60 11-1234 5678');
    expect(waPhoneText('6031234567')).toBe('+6031234567');
    expect(waPhoneText('')).toBe('-');
  });
});

describe('sendWhatsApp provider', () => {
  afterEach(() => setWhatsAppProvider(deepLinkProvider));

  it('defaults to the deep link', async () => {
    await expect(sendWhatsApp({ to: '0123456789', text: 'hi' })).resolves.toEqual({
      kind: 'link',
      link: 'https://wa.me/60123456789?text=hi',
    });
    await expect(sendWhatsApp({ to: '', text: 'hi' })).resolves.toMatchObject({ kind: 'failed' });
  });

  it('can be swapped for an API provider', async () => {
    const api: WhatsAppProvider = { name: 'fake api', send: () => Promise.resolve({ kind: 'sent', providerMessageId: 'wamid.1' }) };
    setWhatsAppProvider(api);
    await expect(sendWhatsApp({ to: '0123456789', text: 'hi' })).resolves.toEqual({ kind: 'sent', providerMessageId: 'wamid.1' });
  });
});
