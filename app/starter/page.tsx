'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { supabase } from '@/lib/supabase/client';
import { BrandLoading } from '@/components/brand-loading';
import { SetupWizard, type SetupActions } from '@/components/setup-wizard';
import { SubjectPicker } from '@/components/subject-picker';
import { BADGE_KEYS, XP_RULES, awardXp, recordMetric, upsertOnboardingProgress } from '@/lib/gamification';
import { connectManageBac, getManageBacStatus, syncManageBac } from '@/lib/managebac';
import { importManageBac } from '@/lib/setup-steps';
import { enableNotifications, getPushStatus, isIosBrowserTab, isPushSupported } from '@/lib/push-notifications';

/** XP, badges and counts are extras: a failure must never stop a student's setup. */
const quietly = (work: Promise<unknown>) => work.catch(() => {});

export default function StarterPage() {
  const router = useRouter();
  const { user, refreshProfile } = useAuth();
  const userId = user?.id;
  const [ready, setReady] = useState<{ connected: boolean; remindersOn: boolean } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void quietly(recordMetric('onboarding_started'));
    Promise.all([
      getManageBacStatus().then((s) => s.connected).catch(() => false),
      isPushSupported() ? getPushStatus().then((s) => s.state === 'enabled').catch(() => false) : false,
    ]).then(([connected, remindersOn]) => {
      if (alive) setReady({ connected, remindersOn });
    });
    return () => {
      alive = false;
    };
  }, [userId]);

  const actions = useMemo<SetupActions>(
    () => ({
      importLink: async (link) => {
        const result = await importManageBac(link, { connect: connectManageBac, sync: syncManageBac });
        if (result.ok) {
          void quietly(upsertOnboardingProgress({ step_managebac_connected: true }));
          void quietly(awardXp(XP_RULES.managebac_connected, 'managebac_connected', BADGE_KEYS.managebac_connected));
          if (result.imported > 0) {
            void quietly(awardXp(XP_RULES.first_task_imported_from_managebac, 'first_task_imported_from_managebac'));
          }
        }
        return result;
      },
      addTask: async (title, due) => {
        if (!userId) return 'Please sign in again and retry.';
        const { error } = await supabase.from('tasks').insert({
          user_id: userId,
          title,
          due_date: due || null,
          category: 'homework',
          priority: 'medium',
          status: 'not_started',
        });
        if (error) return 'We couldn’t save that. Please try again.';
        void quietly(upsertOnboardingProgress({ step_first_task_added: true }));
        void quietly(awardXp(XP_RULES.task_added, 'task_added', BADGE_KEYS.first_task_added));
        return null;
      },
      enableReminders: async () => {
        if (isIosBrowserTab()) {
          return {
            on: false,
            message: 'On iPhone and iPad, first add TaskTrack to your Home Screen: tap Share, then Add to Home Screen. Open it from there and turn reminders on in Settings.',
          };
        }
        const status = await enableNotifications();
        if (status.state === 'enabled') return { on: true, message: 'Reminders are on for this device.' };
        return { on: false, message: status.message ?? 'No problem. You can turn reminders on later in Settings.' };
      },
      track: (step, action) => void quietly(recordMetric('onboarding_step', { step, action })),
      finish: async () => {
        if (userId) {
          await quietly(Promise.resolve(supabase.from('profiles').update({ onboarding_completed: true }).eq('id', userId)));
          void quietly(upsertOnboardingProgress({ step_onboarding_completed: true }));
          void quietly(awardXp(XP_RULES.onboarding_completed, 'onboarding_completed', BADGE_KEYS.onboarding_completed));
          void quietly(recordMetric('onboarding_completed'));
          void quietly(refreshProfile());
        }
        router.push('/app');
      },
    }),
    // refreshProfile is recreated on every render of the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, router]
  );

  if (!ready) return <BrandLoading label="Getting started" />;

  return (
    <SetupWizard
      actions={actions}
      connected={ready.connected}
      remindersOn={ready.remindersOn}
      subjectPicker={(onDone) => <SubjectPicker compact onDone={onDone} />}
    />
  );
}
