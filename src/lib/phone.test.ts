import { describe, expect, it } from 'vitest';
import { formatMyPhone, isMyMobile, normalizeMyPhone } from './phone';

describe('normalizeMyPhone', () => {
  it.each([
    ['012-345 6789', '60123456789'],
    ['+60 12-345 6789', '60123456789'],
    ['60123456789', '60123456789'],
    ['123456789', '60123456789'],
    ['011-1234 5678', '601112345678'],
    ['03-2161 1234', '60321611234'],
  ])('%s -> %s', (input, out) => expect(normalizeMyPhone(input)).toBe(out));

  it('rejects junk', () => {
    expect(normalizeMyPhone('')).toBeNull();
    expect(normalizeMyPhone('12')).toBeNull();
    expect(normalizeMyPhone('+44 20 7946 0958')).toBeNull();
  });
});

describe('isMyMobile', () => {
  it('accepts mobiles, rejects landlines', () => {
    expect(isMyMobile('012-345 6789')).toBe(true);
    expect(isMyMobile('011-1234 5678')).toBe(true);
    expect(isMyMobile('03-2161 1234')).toBe(false);
  });
});

it('formats for display', () => {
  expect(formatMyPhone('60123456789')).toBe('+60 12-345 6789');
});
