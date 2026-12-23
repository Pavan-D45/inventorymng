import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api, ApiError, errorMessage, setSessionEndedHandler, tokenStore } from '../src/lib/api';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  fromPaise,
  parseQuantity,
  toPaise,
} from '../src/lib/format';
import { useSaveKey } from '../src/lib/use-save-key';
import { pretendServer, refusal } from './helpers';

describe('showing values', () => {
  it('groups rupees the Indian way and keeps every paisa of large amounts', () => {
    expect(formatMoney('329978.00')).toBe('₹3,29,978.00');
    expect(formatMoney('0.50')).toBe('₹0.50');
    expect(formatMoney('99999999999999.99')).toBe('₹9,99,99,99,99,99,999.99');
  });
  it('adds money exactly', () => {
    expect(fromPaise(toPaise('0.10') + toPaise('0.2'))).toBe('0.30');
    expect(fromPaise(toPaise('250.50') * 25n + toPaise('10000') * 3n)).toBe('36262.50');
  });
  it('shows dates as DD-MM-YYYY and times in Indian time', () => {
    expect(formatDate('2026-12-23')).toBe('23-12-2026');
    // 20:00 UTC is already the next day in India.
    expect(formatDateTime('2026-12-22T20:00:00.000Z')).toBe('23-12-2026, 01:30');
  });
  it('accepts only whole quantities', () => {
    expect(['7', ' 7 ', '0'].map(parseQuantity)).toEqual([7, 7, 0]);
    expect(['', '-1', '1.5', '1e3', 'abc'].map(parseQuantity)).toEqual([
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('talking to the server', () => {
  const failure = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => e as ApiError,
    );

  it('says what is safe to do when no answer arrives', async () => {
    tokenStore.set('t');
    pretendServer(() => 'no answer');
    const read = await failure(api('/products'));
    const keyed = await failure(api('/returns', { method: 'POST', body: {}, idempotencyKey: 'k' }));
    const plain = await failure(api('/inventory/receipts', { method: 'POST', body: {} }));
    expect(read?.code).toBe('NETWORK');
    expect(keyed?.message).toContain('never be saved twice');
    // Receiving stock has no save-once key: never invite a blind second try.
    expect(plain?.message).toContain('Check the list or the stock history');
  });

  it('ends the session only when the server says the login is no longer valid', async () => {
    tokenStore.set('t');
    const ended = vi.fn();
    setSessionEndedHandler(ended);
    pretendServer(() => refusal(401, 'INVALID_CREDENTIALS'));
    await failure(api('/auth/change-password', { method: 'POST', body: {} }));
    expect(ended).not.toHaveBeenCalled();
    pretendServer(() => refusal(401, 'UNAUTHORIZED'));
    await failure(api('/products'));
    expect(ended).toHaveBeenCalledOnce();
  });

  it('shows the field messages of a validation error', () => {
    const err = new ApiError(400, 'VALIDATION_ERROR', 'Some fields are invalid', [
      { path: 'name', message: 'Name is required' },
    ]);
    expect(errorMessage(err)).toBe('Name is required');
  });
});

it('the save key stays the same for the same content and changes with it', () => {
  const { result } = renderHook(() => useSaveKey());
  const first = result.current.keyFor({ a: 1 });
  expect(first).toMatch(/^[0-9a-f]{32}$/);
  expect(result.current.keyFor({ a: 1 })).toBe(first);
  expect(result.current.keyFor({ a: 2 })).not.toBe(first);
  const third = result.current.keyFor({ a: 2 });
  result.current.reset();
  expect(result.current.keyFor({ a: 2 })).not.toBe(third);
});
