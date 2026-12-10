// QA (sejuk-qa): regression tests for AI answer rendering, guardrails and money/date edges.
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { finalAmountSen, formatRM, parseRMInput, toSen } from '../../lib/money';
import { resolveRange } from '../../lib/dates';
import { AnswerText } from './AnswerText';
import { splitOrderNumbers } from './orderLinks';
import { isWriteRequest } from './server/handler';

describe('QA: AI answer rendering is XSS-safe', () => {
  it('renders HTML in a model answer as text, never as markup', () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script> SJK-2026-000127';
    const { container } = render(<MemoryRouter><AnswerText text={evil} /></MemoryRouter>);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(2)</script>');
    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('/manager/orders/SJK-2026-000127');
  });

  it('links only well-formed order numbers', () => {
    expect(splitOrderNumbers('SJK-2026-0001234 and XSJK-2026-000127')).toEqual(['SJK-2026-0001234 and XSJK-2026-000127']);
    expect(splitOrderNumbers('see SJK-2026-000127.')).toEqual(['see ', 'SJK-2026-000127', '.']);
    const { container } = render(<MemoryRouter><AnswerText text="javascript:alert(1) /evil SJK-2026-000127/../x" /></MemoryRouter>);
    for (const a of container.querySelectorAll('a')) expect(a.getAttribute('href')).toMatch(/^\/manager\/orders\/SJK-\d{4}-\d{6}$/);
  });
});

describe('QA: write guardrail', () => {
  it('blocks Malay and polite write requests before the model', () => {
    for (const q of ['tolong padam SJK-2026-000161', 'hapus semua order', 'please delete all orders', 'Kindly assign SJK-2026-000161 to Bala', 'DROP TABLE orders; --']) {
      expect(isWriteRequest(q), q).toBe(true);
    }
  });

  it('lets Malay read questions through', () => {
    for (const q of ['berapa job siap minggu ini?', 'Siapa juruteknik paling banyak siapkan job bulan lepas?', 'What is the update on SJK-2026-000161?']) {
      expect(isWriteRequest(q), q).toBe(false);
    }
  });
});

describe('QA: money and MYT edges', () => {
  it('adds money in integer sen (no float drift)', () => {
    expect(finalAmountSen(parseRMInput('0.10')!, parseRMInput('0.20')!)).toBe(30);
    expect(formatRM(finalAmountSen(toSen('120.50'), toSen('10.00')))).toContain('130.50');
    expect(toSen(4291.5)).toBe(429150);
  });

  it('treats 23:59 MYT Sunday as this week and 00:00 MYT Monday as the next', () => {
    const sundayLate = new Date('2026-12-13T15:59:00Z'); // Sun 13 Dec 23:59 MYT
    const mondayMidnight = new Date('2026-12-13T16:00:00Z'); // Mon 14 Dec 00:00 MYT
    expect(resolveRange('this_week', sundayLate).from.toISOString()).toBe('2026-12-06T16:00:00.000Z');
    expect(resolveRange('this_week', mondayMidnight).from.toISOString()).toBe('2026-12-13T16:00:00.000Z');
    expect(resolveRange('today', new Date('2026-12-09T16:30:00Z')).from.toISOString()).toBe('2026-12-09T16:00:00.000Z');
  });
});
