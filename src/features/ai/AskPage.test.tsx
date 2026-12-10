import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { splitOrderNumbers } from './orderLinks';
import { AskPage } from './AskPage';

const renderPage = () => render(<MemoryRouter><AskPage /></MemoryRouter>);
const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('AskPage', () => {
  it('splits order numbers out of answer text', () => {
    expect(splitOrderNumbers('A:\nSJK-2026-000127 – Repair')).toEqual(['A:\n', 'SJK-2026-000127', ' – Repair']);
  });

  it('asks an example question, links order numbers and shows how it got the answer', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        answer: 'Last week = 30 Nov – 6 Dec 2026\n\nTechnician Ali completed 1 job last week:\nSJK-2026-000127 – Gas refill',
        range: { label: 'last_week', from: '', to: '', description: '30 Nov – 6 Dec 2026' },
        toolCalls: [{ name: 'list_jobs', args: { range: 'last_week', technician: 'Ali' }, rowCount: 1 }],
        model: 'gemini-test',
        latencyMs: 1200,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'What jobs did technician Ali complete last week?' }));
    const link = await screen.findByRole('link', { name: 'SJK-2026-000127' });
    expect(link).toHaveAttribute('href', '/manager/orders/SJK-2026-000127');
    expect(screen.getByText('How I got this')).toBeInTheDocument();
    expect(screen.getByText(/1 row/)).toBeInTheDocument();
    expect(JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual({
      question: 'What jobs did technician Ali complete last week?',
      history: [],
    });
  });

  it('shows the busy state on 429', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(429, { error: 'busy', message: 'AI is busy, try again in a minute.', retryAfterSec: 20 })));
    renderPage();
    await userEvent.type(screen.getByLabelText('Your question'), 'How many jobs today?{Enter}');
    expect(await screen.findByText('AI is busy, try again in a minute.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again in \d+s/ })).toBeDisabled();
  });

  it('shows an error with retry on server failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(502, { error: 'upstream', message: 'The AI service is unavailable right now.' })));
    renderPage();
    await userEvent.type(screen.getByLabelText('Your question'), 'How many jobs today?{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('The AI service is unavailable right now.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
  });
});
