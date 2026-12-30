'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ArrowRight, Bell, Check, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Logo } from '@/components/logo';
import { ManageBacHelpButton } from '@/components/managebac-help';
import { cn } from '@/lib/utils';
import type { ImportResult } from '@/lib/setup-steps';

export type SetupStep = 'managebac' | 'subjects' | 'reminders';
/** 'manual' is a deadline typed in by hand instead of linking ManageBac. */
export type SetupOutcome = 'done' | 'manual' | 'skipped';
const STEPS: SetupStep[] = ['managebac', 'subjects', 'reminders'];

export interface SetupActions {
  importLink: (link: string) => Promise<ImportResult>;
  /** Returns an error to show, or null. */
  addTask: (title: string, due: string) => Promise<string | null>;
  enableReminders: () => Promise<{ on: boolean; message: string }>;
  track: (step: SetupStep, action: SetupOutcome) => void;
  finish: () => Promise<void>;
}

/** New-student setup: three short steps, one at a time, and every one can be skipped. */
export function SetupWizard({
  actions,
  connected,
  remindersOn,
  subjectPicker,
}: {
  actions: SetupActions;
  /** ManageBac is already linked. */
  connected: boolean;
  remindersOn: boolean;
  subjectPicker: (onDone: () => void) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const [finishing, setFinishing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  const step = STEPS[index];

  // Screen readers and keyboards follow along when the step changes.
  useEffect(() => {
    if (!moved.current) return;
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, [index]);

  const next = async (action: SetupOutcome) => {
    if (finishing) return;
    actions.track(step, action);
    if (index < STEPS.length - 1) {
      moved.current = true;
      setIndex(index + 1);
      return;
    }
    setFinishing(true);
    await actions.finish();
  };

  const titles: Record<SetupStep, [string, string]> = {
    managebac: ['Bring in your deadlines', 'Copy one link from ManageBac and TaskTrack keeps your deadlines up to date.'],
    subjects: ['Which subjects do you take?', 'Tap yours. TaskTrack sorts every task under the right one.'],
    reminders: ['Want a reminder the day before?', 'TaskTrack can tell you when something is due tomorrow.'],
  };

  return (
    <div className="min-h-screen bg-background px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-xl">
        <div className="flex items-center justify-between gap-4">
          <Logo size={40} />
          <p className="text-sm text-muted-foreground">Step {index + 1} of {STEPS.length}</p>
        </div>
        <div className="mt-4 flex gap-1.5" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s} className={cn('h-1.5 flex-1 rounded-full', i <= index ? 'bg-primary' : 'bg-border')} />
          ))}
        </div>

        <h1 ref={heading} tabIndex={-1} className="mt-8 text-2xl font-bold tracking-tight outline-none sm:text-3xl">
          {titles[step][0]}
        </h1>
        <p className="mt-2 text-muted-foreground">{titles[step][1]}</p>

        <div className="mt-6">
          {step === 'managebac' && <ManageBacStep connected={connected} actions={actions} onNext={next} />}
          {step === 'subjects' && (
            <>
              {subjectPicker(() => void next('done'))}
              <SkipButton onClick={() => void next('skipped')} />
            </>
          )}
          {step === 'reminders' && <RemindersStep on={remindersOn} actions={actions} finishing={finishing} onNext={next} />}
        </div>
      </div>
    </div>
  );
}

type Next = (action: SetupOutcome) => Promise<void>;

function SkipButton({ onClick, disabled, label = 'Skip for now' }: { onClick: () => void; disabled?: boolean; label?: string }) {
  return (
    <Button type="button" variant="ghost" className="mt-3 w-full text-muted-foreground" onClick={onClick} disabled={disabled}>
      {label}
    </Button>
  );
}

function ManageBacStep({ connected, actions, onNext }: { connected: boolean; actions: SetupActions; onNext: Next }) {
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Extract<ImportResult, { ok: true }> | null>(null);
  const [manual, setManual] = useState(false);

  const connect = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !link.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await actions.importLink(link);
      if (r.ok) {
        setLink('');
        setResult(r);
      } else setError(r.error);
    } catch {
      setError('Something went wrong. Please try again.');
    }
    setBusy(false);
  };

  if (connected || result) {
    const n = result?.imported ?? 0;
    return (
      <div>
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-emerald-300/60 bg-emerald-50 p-5 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-100">
          <Check className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <div>
            <p className="font-semibold">{n > 0 ? `${n} deadline${n === 1 ? '' : 's'} brought in` : 'ManageBac is connected'}</p>
            <p className="mt-1 text-sm opacity-90">
              {result?.pending ? 'Your deadlines will appear in a few minutes.' : 'New ones will come in on their own.'}
            </p>
          </div>
        </div>
        <Button size="lg" className="mt-6 w-full" onClick={() => void onNext('done')}>
          Next <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </div>
    );
  }

  if (manual) return <ManualTask actions={actions} onNext={onNext} onBack={() => setManual(false)} />;

  return (
    <div>
      <ol className="space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <Item n={1} title="Open your ManageBac calendar">
          <Button asChild variant="outline" size="sm" className="mt-2">
            <a href="https://www.managebac.com/login" target="_blank" rel="noopener noreferrer">
              Open ManageBac <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
            </a>
          </Button>
        </Item>
        <Item n={2} title="Click “Subscribe to Calendar” and copy the link" />
        <Item n={3} title="Paste it here">
          <form onSubmit={connect} className="mt-2 space-y-3">
            <Label htmlFor="managebac-url" className="sr-only">ManageBac calendar link</Label>
            <Input
              id="managebac-url"
              placeholder="webcal://…"
              value={link}
              onChange={(e) => { setLink(e.target.value); setError(null); }}
              disabled={busy}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              aria-describedby="managebac-private"
            />
            {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={busy || !link.trim()}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {busy ? 'Bringing in your deadlines…' : 'Connect'}
            </Button>
            <p id="managebac-private" className="text-xs text-muted-foreground">
              This link is private, so don’t share it. TaskTrack stores it encrypted.
            </p>
          </form>
        </Item>
      </ol>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2">
        <ManageBacHelpButton label="I can’t find the link" />
        <Button type="button" variant="link" size="sm" onClick={() => setManual(true)}>My school doesn’t use ManageBac</Button>
      </div>
      <SkipButton onClick={() => void onNext('skipped')} disabled={busy} />
    </div>
  );
}

function Item({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-bold text-primary">{n}</span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="font-medium">{title}</p>
        {children}
      </div>
    </li>
  );
}

function ManualTask({ actions, onNext, onBack }: { actions: SetupActions; onNext: Next; onBack: () => void }) {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !title.trim()) return;
    setBusy(true);
    setError(null);
    const problem = await actions.addTask(title.trim(), due).catch(() => 'We couldn’t save that. Please try again.');
    setBusy(false);
    if (problem) setError(problem);
    else await onNext('manual');
  };

  return (
    <div>
      <form onSubmit={save} className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <p className="text-sm text-muted-foreground">No problem. Add the next thing you have due.</p>
        <div className="space-y-1.5">
          <Label htmlFor="first-task">What is it?</Label>
          <Input id="first-task" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Chemistry lab report" maxLength={200} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="first-due">When is it due?</Label>
          <Input id="first-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </div>
        {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !title.trim()}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add it
        </Button>
      </form>
      <Button type="button" variant="link" size="sm" className="mt-3 w-full" onClick={onBack} disabled={busy}>Use ManageBac instead</Button>
      <SkipButton onClick={() => void onNext('skipped')} disabled={busy} />
    </div>
  );
}

function RemindersStep({ on, actions, finishing, onNext }: { on: boolean; actions: SetupActions; finishing: boolean; onNext: Next }) {
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ on: boolean; message: string } | null>(null);
  const enabled = on || !!state?.on;

  const enable = async () => {
    setBusy(true);
    setState(await actions.enableReminders().catch(() => ({ on: false, message: 'That didn’t work. You can turn reminders on later in Settings.' })));
    setBusy(false);
  };

  const finishButton = (
    <Button size="lg" className="mt-6 w-full" onClick={() => void onNext(enabled ? 'done' : 'skipped')} disabled={finishing}>
      {finishing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Go to my dashboard
    </Button>
  );

  if (enabled || state) {
    return (
      <div>
        <p
          role="status"
          className={cn(
            'rounded-2xl p-5 text-sm',
            enabled
              ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-100'
              : 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-100'
          )}
        >
          {state?.message ?? 'Reminders are on for this device.'}
        </p>
        {finishButton}
      </div>
    );
  }

  return (
    <div>
      <Button size="lg" className="w-full" onClick={() => void enable()} disabled={busy || finishing}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Bell className="mr-2 h-4 w-4" />}
        {busy ? 'Waiting for your browser…' : 'Turn on reminders'}
      </Button>
      <SkipButton label={finishing ? 'Opening your dashboard…' : 'No thanks, go to my dashboard'} onClick={() => void onNext('skipped')} disabled={busy || finishing} />
    </div>
  );
}
