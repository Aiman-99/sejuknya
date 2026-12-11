// Document Understanding UI: prefill planning + the Create Order page with the
// extraction API mocked (no network, no model).
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '../../test/fixtures';
import { EMPTY_ORDER_FORM } from '../admin/orderForm';
import type { ExtractResponse } from './extractContract';
import type { ExtractResult } from './extractApi';
import { planPrefill } from './prefill';

vi.mock('../../lib/supabase', () => ({ supabase: fakeSupabase, supabaseConfigured: true }));
const createOrder = vi.fn();
vi.mock('../admin/api', () => ({ createOrder: (...a: unknown[]) => createOrder(...a) }));
let nextResult: ExtractResult;
const extractJobSheet = vi.fn(async () => nextResult);
vi.mock('./extractApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./extractApi')>()),
  extractJobSheet: (...a: unknown[]) => (extractJobSheet as (...x: unknown[]) => Promise<ExtractResult>)(...a),
}));

const { AppProviders } = await import('../../app/AppProviders');
const { CreateOrderPage } = await import('../admin/CreateOrderPage');

const RESULT: ExtractResponse = {
  fields: {
    customer_name: 'Tan Wei Ming',
    customer_phone: '+60 12-345 6702',
    address: '7-2, Jalan PJU 5/12, Kota Damansara, 47810 Petaling Jaya',
    service_type: 'repair',
    service_details: 'Aircond not cold, compressor noisy.',
    amount: '350.00',
    date: '2026-12-15',
    time: '14:30',
  },
  confidence: { customer_name: 'high', customer_phone: 'high', address: 'low', service_type: 'high', service_details: 'high', amount: 'low', date: 'high', time: 'high' },
  notes: ['Amount partly smudged.'],
  model: 'mock',
  latencyMs: 1200,
};

describe('planPrefill', () => {
  it('fills empty fields, maps names and keeps confidence', () => {
    const plan = planPrefill(EMPTY_ORDER_FORM, RESULT);
    expect(plan.apply).toEqual({
      customerName: 'Tan Wei Ming',
      customerPhone: '+60 12-345 6702',
      address: '7-2, Jalan PJU 5/12, Kota Damansara, 47810 Petaling Jaya',
      serviceType: 'repair',
      problemDescription: 'Aircond not cold, compressor noisy.',
      quotedPrice: '350.00',
      scheduledAt: '2026-12-15T14:30',
    });
    expect(plan.conflicts).toEqual([]);
    expect(plan.confidence).toMatchObject({ customerName: 'high', address: 'low', quotedPrice: 'low', scheduledAt: 'high' });
  });

  it('never overwrites typed values silently: different values become conflicts, equal ones are skipped', () => {
    const plan = planPrefill({ ...EMPTY_ORDER_FORM, customerName: 'Someone Else', quotedPrice: '350.00' }, RESULT);
    expect(plan.apply.customerName).toBeUndefined();
    expect(plan.conflicts).toEqual([{ field: 'customerName', current: 'Someone Else', proposed: 'Tan Wei Ming' }]);
    expect(plan.apply.quotedPrice).toBeUndefined();
    expect(plan.confidence.quotedPrice).toBeUndefined();
  });

  it('skips null fields and flags a date without time as "please verify"', () => {
    const plan = planPrefill(EMPTY_ORDER_FORM, {
      ...RESULT,
      fields: { ...RESULT.fields, customer_phone: null, time: null },
      notes: [],
    });
    expect(plan.apply.customerPhone).toBeUndefined();
    expect(plan.apply.scheduledAt).toBe('2026-12-15T09:00');
    expect(plan.confidence.scheduledAt).toBe('low');
    expect(plan.notes.join(' ')).toMatch(/No time on the sheet/);
  });
});

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/admin/orders/new', element: <CreateOrderPage /> },
      { path: '/admin/orders/:no/summary', element: <p>summary page</p> },
    ],
    { initialEntries: ['/admin/orders/new'] },
  );
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

const sheet = () => new File(['fake'], 'sheet.png', { type: 'image/png' });

describe('Create Order: upload job sheet (AI)', () => {
  beforeEach(() => {
    createOrder.mockReset();
    extractJobSheet.mockClear();
    nextResult = { ok: true, data: RESULT };
  });

  it('pre-fills the form with badges and notes, and saves nothing until Create', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.upload(await screen.findByLabelText('Job sheet photo or PDF'), sheet());

    expect(await screen.findByText(/Prefilled from sheet\.png/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Customer name/)).toHaveValue('Tan Wei Ming');
    expect(screen.getByLabelText(/Phone/)).toHaveValue('+60 12-345 6702');
    expect(screen.getByLabelText(/Service type/)).toHaveValue('repair');
    expect(screen.getByLabelText(/Quoted price/)).toHaveValue('350.00');
    expect(screen.getByLabelText(/Scheduled date/)).toHaveValue('2026-12-15T14:30');
    expect(screen.getByText('Amount partly smudged.')).toBeInTheDocument();

    // high → "AI · check", low → amber "AI · please verify", linked to the input for screen readers
    const name = screen.getByLabelText(/Customer name/);
    expect(document.getElementById('f-customerName-ai')).toHaveTextContent('AI · check');
    expect(name.getAttribute('aria-describedby')).toContain('f-customerName-ai');
    expect(document.getElementById('f-quotedPrice-ai')).toHaveTextContent('AI · please verify');
    expect(screen.getByLabelText(/Quoted price/).className).toMatch(/amber/);

    expect(createOrder).not.toHaveBeenCalled();
  });

  it('removes the badge once the admin edits the field', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.upload(await screen.findByLabelText('Job sheet photo or PDF'), sheet());
    await screen.findByText(/Prefilled from/);
    await user.type(screen.getByLabelText(/Quoted price/), '0');
    expect(document.getElementById('f-quotedPrice-ai')).toBeNull();
    expect(document.getElementById('f-customerName-ai')).not.toBeNull();
  });

  it('asks before overwriting fields the admin already filled', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(/Customer name/), 'Typed Name');
    await user.upload(screen.getByLabelText('Job sheet photo or PDF'), sheet());

    const group = await screen.findByRole('group', { name: 'Fields you already filled' });
    expect(within(group).getByText(/Typed Name/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Customer name/)).toHaveValue('Typed Name');
    expect(screen.getByLabelText(/Phone/)).toHaveValue('+60 12-345 6702'); // empty ones are filled anyway

    await user.click(within(group).getByRole('button', { name: 'Use job sheet values' }));
    expect(screen.getByLabelText(/Customer name/)).toHaveValue('Tan Wei Ming');
    expect(screen.queryByRole('group', { name: 'Fields you already filled' })).toBeNull();
  });

  it('keeps typed values when the admin chooses "Keep mine"', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(/Customer name/), 'Typed Name');
    await user.upload(screen.getByLabelText('Job sheet photo or PDF'), sheet());
    await user.click(await screen.findByRole('button', { name: 'Keep mine' }));
    expect(screen.getByLabelText(/Customer name/)).toHaveValue('Typed Name');
    expect(document.getElementById('f-customerName-ai')).toBeNull();
  });

  it('shows the busy message on 429 with a retry, and the form stays usable', async () => {
    nextResult = { ok: false, status: 429, error: { error: 'busy', message: 'AI is busy, try again in a minute.', retryAfterSec: 30 } };
    const user = userEvent.setup();
    renderPage();
    await user.upload(await screen.findByLabelText('Job sheet photo or PDF'), sheet());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('AI is busy');
    expect(alert).toHaveTextContent('about 30 s');
    expect(alert).toHaveTextContent('fill in the form by hand');

    nextResult = { ok: true, data: RESULT };
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/Prefilled from sheet\.png/)).toBeInTheDocument();
    expect(extractJobSheet).toHaveBeenCalledTimes(2);
  });

  it('shows "couldn\'t read" without changing the form', async () => {
    nextResult = { ok: false, status: 422, error: { error: 'unreadable', message: "Couldn't read this document." } };
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(/Customer name/), 'Typed Name');
    await user.upload(screen.getByLabelText('Job sheet photo or PDF'), sheet());
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't read the job sheet");
    expect(screen.getByLabelText(/Customer name/)).toHaveValue('Typed Name');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('rejects unsupported files in the browser without calling the API', async () => {
    const user = userEvent.setup({ applyAccept: false });
    renderPage();
    await user.upload(await screen.findByLabelText('Job sheet photo or PDF'), new File(['x'], 'notes.txt', { type: 'text/plain' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('is not a JPG, PNG, WebP photo or a PDF');
    expect(extractJobSheet).not.toHaveBeenCalled();
  });

  it('links the three fictional samples', async () => {
    renderPage();
    expect(await screen.findByText(/Try a sample job sheet/)).toBeInTheDocument();
    for (const f of ['job-sheet-clean.pdf', 'job-sheet-photo.png', 'job-sheet-handwritten.png']) {
      expect(document.querySelector(`a[href="/samples/${f}"]`)).not.toBeNull();
    }
  });
});
