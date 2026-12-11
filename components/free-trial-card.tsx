'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Crown, Gift, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase/client';
import { useAuth } from '@/lib/auth-context';
import { usePremiumTrial, logUpgradeViewed, TRIAL_DAYS } from '@/lib/premium-trial';
import { PRO_MONTH_PRICE_INR } from '@/lib/premium-contact';

const HIDE_KEY = 'tasktrack:trial-card-hidden-until';
/** Closing the offer hides it for 3 days, so it never nags. */
const HIDE_MS = 3 * 24 * 60 * 60 * 1000;

function hiddenNow(): boolean {
  try {
    return Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}

function daysLeft(endsAt: string): number {
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 86_400_000));
}

/**
 * The free week of Premium, made easy to find:
 * - Free students who never used it see "Try Premium free for 7 days" with one tap to start.
 * - Students on the trial see how many days are left and a link to keep Premium.
 * Hidden for everyone else (paid, or trial used and over).
 */
export function FreeTrialCard({ source, className }: { source: string; className?: string }) {
  const { user } = useAuth();
  const trial = usePremiumTrial();
  const [hidden, setHidden] = useState(true);
  const [endsAt, setEndsAt] = useState<string | null>(null);

  useEffect(() => {
    setHidden(hiddenNow());
  }, []);

  // A running trial: read when it ends (RLS lets students read only their own row).
  useEffect(() => {
    if (!user) return;
    let alive = true;
    supabase
      .from('premium_trials')
      .select('ends_at')
      .maybeSingle()
      .then(({ data }) => {
        const e = (data as { ends_at?: string } | null)?.ends_at;
        if (alive) setEndsAt(e && new Date(e).getTime() > Date.now() ? e : null);
      });
    return () => {
      alive = false;
    };
  }, [user, trial.eligible]);

  const showOffer = trial.eligible === true && !hidden;
  useEffect(() => {
    if (showOffer) logUpgradeViewed(`trial_card_${source}`);
  }, [showOffer, source]);

  if (endsAt) {
    const left = daysLeft(endsAt);
    return (
      <div
        className={`flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-300/60 bg-emerald-50 p-4 text-sm dark:border-emerald-500/30 dark:bg-emerald-500/10 ${className ?? ''}`}
      >
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
          <Check className="h-4 w-4" />
        </span>
        <div className="min-w-[12rem] flex-1">
          <p className="font-semibold text-emerald-900 dark:text-emerald-100">
            Premium free trial: {left <= 1 ? 'last day' : `${left} days left`}
          </p>
          <p className="text-emerald-900/80 dark:text-emerald-100/80">
            Use the extra credits on quizzes, plans and every study tool. It switches back to Free by itself, nothing to cancel.
          </p>
        </div>
        <Button asChild size="sm" variant="outline">
          <Link href="/app/premium">Keep Premium</Link>
        </Button>
      </div>
    );
  }

  if (!showOffer) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(HIDE_KEY, String(Date.now() + HIDE_MS));
    } catch {
      // Storage blocked: just hide it for this visit.
    }
    setHidden(true);
  };

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-amber-300/70 bg-gradient-to-br from-amber-50 via-orange-50 to-rose-50 p-4 text-sm dark:border-amber-500/30 dark:from-amber-500/10 dark:via-orange-500/10 dark:to-rose-500/10 ${className ?? ''}`}
      role="region"
      aria-label="Free Premium trial"
    >
      <button
        onClick={dismiss}
        aria-label="Hide the free trial offer"
        className="absolute right-2 top-2 rounded-lg p-1.5 text-amber-700/70 hover:bg-amber-100 hover:text-amber-900 dark:text-amber-300 dark:hover:bg-amber-500/20"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex flex-wrap items-center gap-3 pr-6">
        <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm">
          <Crown className="h-4 w-4" />
        </span>
        <div className="min-w-[12rem] flex-1">
          <p className="font-semibold text-amber-950 dark:text-amber-100">Try Premium free for {TRIAL_DAYS} days</p>
          <p className="text-amber-900/80 dark:text-amber-100/80">
            500 AI credits and every study tool for a week. No card, no payment, and it goes back to Free on its own. After that it&apos;s ₹{PRO_MONTH_PRICE_INR} a month if you want to keep it.
          </p>
          {trial.error && <p className="mt-1 text-xs text-red-600">{trial.error}</p>}
        </div>
        <Button
          size="sm"
          className="gap-1.5 bg-gradient-to-r from-amber-500 to-orange-600 text-white hover:from-amber-600 hover:to-orange-700"
          disabled={trial.busy}
          onClick={() => void trial.start()}
        >
          <Gift className="h-3.5 w-3.5" /> {trial.busy ? 'Starting…' : 'Start free week'}
        </Button>
      </div>
    </div>
  );
}
