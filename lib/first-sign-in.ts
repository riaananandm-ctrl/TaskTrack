import { safeNextPath } from '@/lib/safe-next';

interface SignInTimes {
  created_at?: string;
  last_sign_in_at?: string;
}

/** True when this sign-in is the one that made the account (both times come from the server). */
export function isFirstSignIn(user: SignInTimes): boolean {
  const made = Date.parse(user.created_at ?? '');
  const signedIn = Date.parse(user.last_sign_in_at ?? '');
  return Number.isFinite(made) && Number.isFinite(signedIn) && signedIn - made < 60_000;
}

/**
 * Where "Continue with Google" lands: the page they asked for, else setup for a new
 * student (the same as an email sign-up), else back where they were.
 */
export function afterGooglePath(user: SignInTimes, next: string | null, lastRoute: string | null): string {
  return safeNextPath(next) || (isFirstSignIn(user) ? '/starter' : lastRoute || '/app');
}
