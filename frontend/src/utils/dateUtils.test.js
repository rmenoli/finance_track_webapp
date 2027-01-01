import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatLocalDate, isFutureDate } from './dateUtils.js';

describe('formatLocalDate', () => {
  it('formats a local date as YYYY-MM-DD with zero-padding', () => {
    const date = new Date(2027, 0, 5, 9, 30, 0);
    assert.equal(formatLocalDate(date), '2027-01-05');
  });

  it('preserves local calendar date just after local midnight', () => {
    // In positive UTC offsets (e.g. UTC+1), 00:15 local is still the previous day in UTC
    const justAfterMidnight = new Date(2027, 0, 1, 0, 15, 0);
    assert.equal(formatLocalDate(justAfterMidnight), '2027-01-01');
  });

  it('preserves local calendar date just before local midnight', () => {
    // In negative UTC offsets (e.g. UTC-5), 23:45 local is already the next day in UTC
    const justBeforeMidnight = new Date(2027, 0, 1, 23, 45, 0);
    assert.equal(formatLocalDate(justBeforeMidnight), '2027-01-01');
  });
});

describe('isFutureDate', () => {
  it('returns false for today in local timezone', () => {
    // Regression test: previously `new Date("2027-01-01")` (UTC midnight) was compared
    // against local midnight, rejecting today's date in all UTC+ timezones.
    const now = new Date(2027, 0, 1, 22, 17, 0);
    assert.equal(isFutureDate('2027-01-01', now), false);
  });

  it('returns false for today just after local midnight', () => {
    const now = new Date(2027, 0, 1, 0, 5, 0);
    assert.equal(isFutureDate('2027-01-01', now), false);
  });

  it('returns false for past dates', () => {
    const now = new Date(2027, 0, 1, 12, 0, 0);
    assert.equal(isFutureDate('2026-12-31', now), false);
    assert.equal(isFutureDate('2026-01-01', now), false);
  });

  it('returns true for tomorrow', () => {
    const now = new Date(2027, 0, 1, 23, 59, 59);
    assert.equal(isFutureDate('2027-01-02', now), true);
  });

  it('returns true across year boundary', () => {
    const now = new Date(2026, 11, 31, 23, 59, 59);
    assert.equal(isFutureDate('2027-01-01', now), true);
  });
});
