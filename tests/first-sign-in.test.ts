import { describe, expect, test } from 'vitest';
import { afterGooglePath, isFirstSignIn } from '@/lib/first-sign-in';

const made = '2026-12-30T06:00:00.000Z';
const fresh = { created_at: made, last_sign_in_at: '2026-12-30T06:00:00.400Z' };
const returning = { created_at: made, last_sign_in_at: '2027-01-02T06:00:00.000Z' };

describe('where Google sign-in lands', () => {
  test('spots a brand-new account', () => {
    expect(isFirstSignIn(fresh)).toBe(true);
    expect(isFirstSignIn(returning)).toBe(false);
    expect(isFirstSignIn({ created_at: made })).toBe(false);
    expect(isFirstSignIn({ created_at: 'nope', last_sign_in_at: 'nope' })).toBe(false);
  });

  test('new students see setup, returning students go back to the app', () => {
    expect(afterGooglePath(fresh, null, null)).toBe('/starter');
    expect(afterGooglePath(fresh, null, '/app/tasks')).toBe('/starter');
    expect(afterGooglePath(returning, null, '/app/tasks')).toBe('/app/tasks');
    expect(afterGooglePath(returning, null, null)).toBe('/app');
  });

  test('a page they asked for always wins', () => {
    expect(afterGooglePath(fresh, '/app/premium', null)).toBe('/app/premium');
    expect(afterGooglePath(fresh, '//evil.example', null)).toBe('/starter');
  });
});
