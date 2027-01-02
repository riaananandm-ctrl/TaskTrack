'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Hand, Loader2, Lock, Mic, MicOff, Phone, PhoneOff, Play, Send, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { getProfileEntitlements } from '@/lib/entitlements';
import { useAiCredits } from '@/lib/ai-credits';
import { embedUrl } from '@/lib/videos';
import { START, TutorCall, type CallState, type Phase } from '@/lib/voice-tutor/call';
import { isHandheld } from '@/lib/voice-tutor/speaker';
import { TutorBoard } from '@/components/voice-tutor-board';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const STATUS: Record<Phase, string> = {
  idle: '',
  loading: 'Getting your tutor ready…',
  listening: 'Your turn. Just talk.',
  hearing: 'Listening. Take your time.',
  thinking: 'Thinking…',
  speaking: 'Talking. Cut in any time.',
  watching: 'Watching the video. Pause it to ask something.',
  ended: 'Call ended',
};

export function VoiceTutor() {
  const { profile } = useAuth();
  const { credits } = useAiCredits();
  if (!profile) return <Loader2 className="mx-auto mt-24 h-6 w-6 animate-spin text-muted-foreground" aria-label="Loading" />;
  return <TutorScreen unlocked={getProfileEntitlements(profile).voiceTutor} creditsLeft={credits?.remaining ?? null} />;
}

export function TutorScreen({ unlocked, creditsLeft }: { unlocked: boolean; creditsLeft: number | null }) {
  const [topic, setTopic] = useState('');
  const [typed, setTyped] = useState('');
  const [call, setCall] = useState<CallState>(START);
  const ref = useRef<TutorCall | null>(null);
  const talk = useRef<HTMLDivElement>(null);
  const orb = useRef<HTMLDivElement>(null);
  const [callNumber, setCallNumber] = useState(0);
  const [full, setFull] = useState(false);
  const onStudent = useCallback((text: string, drew: boolean) => ref.current?.studentBoard(text, drew), []);
  const [handheld, setHandheld] = useState(false);
  useEffect(() => setHandheld(isHandheld(navigator)), []);

  // Leaving the page hangs up, so the microphone never stays on by itself.
  useEffect(() => () => ref.current?.end(), []);
  useEffect(() => { talk.current?.scrollTo({ top: talk.current.scrollHeight }); }, [call.lines]);

  const start = () => {
    ref.current?.end();
    const next = new TutorCall(topic.trim(), (s) => { if (ref.current === next) setCall(s); });
    ref.current = next;
    // Straight to the page: the meter moves far too often to redraw everything.
    next.onLevel = (v) => orb.current?.style.setProperty('--level', v.toFixed(2));
    setCall(START);
    setCallNumber((n) => n + 1); // a new call gets a new board
    void next.start().catch(() => {
      next.end();
      setCall((c) => ({ ...c, problem: { code: 'start', message: 'The call could not start. Refresh the page and try again.' } }));
    });
  };

  const sendTyped = () => {
    ref.current?.type(typed);
    setTyped('');
  };

  const live = call.phase !== 'idle' && call.phase !== 'ended';
  useEffect(() => { if (!live) setFull(false); }, [live]);
  const status = call.phase === 'speaking' && call.echo === 'constant' ? 'Talking. Tap the hand to cut in.'
    : call.phase === 'hearing' && call.pausing ? 'Finished? I’ll answer in a moment.' : STATUS[call.phase];
  const lastTutor = [...call.lines].reverse().find((l) => l.who === 'tutor')?.text;

  const buttons = live && (
    <div className="flex items-center gap-3">
      <Button
        type="button" variant="outline" size="icon" className="h-12 w-12 rounded-full"
        disabled={call.mic === 'blocked' || call.phase === 'loading' || call.phase === 'watching'}
        onClick={() => ref.current?.setMuted(call.mic === 'on')}
        aria-label={call.mic === 'muted' ? 'Unmute' : 'Mute'} aria-pressed={call.mic === 'muted'}
      >
        {call.mic === 'on' ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
      </Button>
      <Button type="button" variant="destructive" size="icon" className="h-14 w-14 rounded-full" onClick={() => ref.current?.end()} aria-label="End call">
        <PhoneOff className="h-6 w-6" />
      </Button>
      {call.phase === 'hearing' ? (
        <Button type="button" size="icon" className="h-12 w-12 rounded-full" onClick={() => ref.current?.finishNow()} aria-label="I’m done, answer now" title="I’m done, answer now">
          <Check className="h-5 w-5" />
        </Button>
      ) : (
        <Button
          type="button" variant="outline" size="icon" className="h-12 w-12 rounded-full"
          disabled={call.phase !== 'speaking'} onClick={() => ref.current?.hush()} aria-label="Stop talking" title="Stop talking"
        >
          <Hand className="h-5 w-5" />
        </Button>
      )}
    </div>
  );

  return (
    <div className={cn('mx-auto space-y-6', live ? 'max-w-[96rem]' : 'max-w-6xl')}>
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Voice Tutor</h1>
        <p className="mt-1 text-muted-foreground">
          Your tutor plays a short video, explains it on the whiteboard, then checks you’ve got it. Interrupt whenever you like.
        </p>
      </div>

      {call.problem && (
        <div role="alert" className="rounded-lg border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          {call.problem.message}
          {(call.problem.code === 'credits' || call.problem.code === 'premium') && (
            <Link href="/app/premium" className="ml-1 font-semibold underline">See plans</Link>
          )}
        </div>
      )}

      {!unlocked ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><Lock className="h-5 w-5" /></span>
          <h2 className="mt-4 text-lg font-semibold">The Voice Tutor is part of Premium and Max</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
            A live call with an AI tutor that plays a short video with you, explains it out loud on a whiteboard and checks you’ve understood.
          </p>
          <Button asChild className="mt-5"><Link href="/app/premium">See plans</Link></Button>
        </div>
      ) : !live ? (
        <form
          onSubmit={(e) => { e.preventDefault(); start(); }}
          className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"
        >
          <label htmlFor="tutor-topic" className="text-sm font-semibold">What do you want to study?</label>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row">
            <Input
              id="tutor-topic" value={topic} maxLength={120} onChange={(e) => setTopic(e.target.value)}
              placeholder="Photosynthesis, quadratics, or leave it blank" className="h-11"
            />
            <Button type="submit" size="lg" className="h-11 gap-2"><Phone className="h-4 w-4" /> {call.phase === 'ended' ? 'Call again' : 'Start call'}</Button>
          </div>
          <ul className="mt-5 space-y-1.5 text-sm text-muted-foreground">
            <li>Each answer uses 1 or 2 AI credits.{creditsLeft !== null ? ` You have ${creditsLeft} left this month.` : ''}</li>
            <li>{handheld
              ? 'On a phone or tablet the tutor uses your device’s own voice. For the best voice, call from a laptop.'
              : 'The first call downloads the tutor’s voice (about 330 MB), so use Wi-Fi. After that it starts quickly.'}</li>
            <li>What you say goes to Groq to be turned into text. TaskTrack doesn’t save recordings or the call.</li>
            <li>The tutor answers about a second after you finish, and waits longer if you stop mid-sentence.</li>
            <li>The tutor is an AI and can be wrong. Check anything important.</li>
          </ul>
        </form>
      ) : null}

      {(live || call.lines.length > 0) && unlocked && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className={full ? 'fixed inset-0 z-[70] flex flex-col gap-3 bg-background p-3' : 'min-w-0 space-y-4 max-lg:order-2'}>
            {call.video && <div className={full ? 'mx-auto w-full max-w-4xl overflow-y-auto' : ''}><VideoPanel key={call.video.videoId} video={call.video} onClose={(w) => ref.current?.closeVideo(w)} onAsk={() => ref.current?.pauseVideo()} onPlay={() => ref.current?.keepWatching()} onTime={(s) => ref.current?.videoAt(s)} /></div>}
            <TutorBoard
              key={callNumber}
              board={call.board} pages={call.pages} talking={call.phase === 'speaking'} full={full} onFull={setFull}
              onNewPage={() => ref.current?.newPage()} onStudent={onStudent}
            />
            {full && (
              <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
                <div className="min-w-0 max-w-2xl flex-1 basis-64">
                  <p className="text-sm font-semibold">{status}</p>
                  <p className="line-clamp-2 text-sm text-muted-foreground">{call.problem?.message ?? lastTutor}</p>
                </div>
                {buttons}
              </div>
            )}
          </div>
          <div className="min-w-0 space-y-4 max-lg:contents">
          <section aria-label="Call" className="flex flex-col items-center rounded-2xl border border-border bg-card p-5 shadow-sm">
            <div ref={orb}><Orb phase={call.phase} /></div>
            <p role="status" className="mt-3 text-center text-sm font-medium">{status}</p>

            {call.phase === 'loading' && (
              <div className="mt-4 w-full max-w-xs text-center">
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${Math.round(call.loaded * 100)}%` }} />
                </div>
                {call.loaded > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {call.loaded < 0.99 ? `Downloading the voice, ${Math.round(call.loaded * 100)}%` : 'Almost there, warming up the voice'}
                  </p>
                )}
                <button type="button" onClick={() => ref.current?.skipVoice()} className="mt-3 text-xs text-muted-foreground underline hover:text-foreground">
                  Start now with a basic voice
                </button>
              </div>
            )}
            {live && call.phase !== 'loading' && call.mic === 'blocked' && (
              <p className="mt-3 max-w-sm text-center text-xs text-muted-foreground">
                I can’t use your microphone. Allow it in your browser’s site settings and call again, or type below.
              </p>
            )}
            {live && call.phase !== 'loading' && call.voice === 'device' && (
              <p className="mt-3 max-w-sm text-center text-xs text-muted-foreground">
                Using your device’s basic voice.
              </p>
            )}
            {live && call.echo && (
              <p className="mt-3 max-w-sm text-center text-xs text-muted-foreground">
                {call.echo === 'some'
                  ? 'The tutor keeps hearing background sound. Headphones will help.'
                  : 'It’s too noisy to cut in by talking. Tap the hand to stop the tutor, or use headphones.'}
              </p>
            )}

            {live && call.mic === 'on' && call.unheard && (
              <p className="mt-3 max-w-sm text-center text-xs font-medium text-amber-700 dark:text-amber-300">
                I can’t hear you yet. If you’re talking and the ring doesn’t move, {call.mics.length > 1 ? 'pick another microphone below' : 'check your microphone is on'}, or type to me.
              </p>
            )}
            {buttons && <div className="mt-4">{buttons}</div>}
            {live && call.phase !== 'loading' && call.mics.length > 1 && (
              <label className="mt-4 w-full max-w-md text-xs text-muted-foreground">
                Microphone
                <select
                  value={call.micId} onChange={(e) => void ref.current?.useMic(e.target.value)} disabled={call.mic !== 'on'}
                  className="mt-1 block h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                >
                  {!call.mics.some((m) => m.id === call.micId) && <option value={call.micId}>Current microphone</option>}
                  {call.mics.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            )}

            {live && call.phase !== 'loading' && (
              <form onSubmit={(e) => { e.preventDefault(); sendTyped(); }} className="mt-4 flex w-full max-w-md gap-2">
                <Input value={typed} maxLength={1500} onChange={(e) => setTyped(e.target.value)} placeholder="Or type here" aria-label="Type to your tutor" />
                <Button type="submit" size="icon" variant="outline" disabled={!typed.trim()} aria-label="Send"><Send className="h-4 w-4" /></Button>
              </form>
            )}
          </section>

            <section aria-label="What was said" className="max-lg:order-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
              <h2 className="text-sm font-semibold">What was said</h2>
              <div ref={talk} className="mt-2 max-h-80 space-y-3 overflow-y-auto text-sm">
                {call.lines.length === 0 && <p className="text-muted-foreground">Your conversation shows up here.</p>}
                {call.lines.map((l) => (
                  <p key={l.id} className="break-words">
                    <span className={cn('block text-xs font-semibold', l.who === 'tutor' ? 'text-primary' : 'text-muted-foreground')}>
                      {l.who === 'tutor' ? 'Tutor' : 'You'}
                    </span>
                    {l.text}
                  </p>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function Orb({ phase }: { phase: Phase }) {
  return (
    <div className="relative flex h-24 w-24 lg:h-32 lg:w-32 items-center justify-center" aria-hidden>
      {phase === 'speaking' && (
        <span className={cn('absolute inset-3 rounded-full opacity-30 motion-safe:animate-ping bg-primary')} />
      )}
      {(phase === 'listening' || phase === 'hearing') && (
        <span className="absolute inset-2 rounded-full bg-[#3CC9B0]/40 transition-transform duration-100" style={{ transform: 'scale(calc(0.75 + var(--level, 0) * 0.6))' }} />
      )}
      <span
        className={cn(
          'relative flex h-16 w-16 items-center justify-center rounded-full text-white lg:h-24 lg:w-24 shadow-lg transition-colors duration-300',
          phase === 'speaking' ? 'bg-primary' : phase === 'hearing' ? 'bg-[#3CC9B0]' : phase === 'ended' ? 'bg-muted-foreground' : 'bg-[#1F3354]',
        )}
      >
        {phase === 'thinking' || phase === 'loading'
          ? <Loader2 className="h-7 w-7 lg:h-10 lg:w-10 motion-safe:animate-spin" />
          : phase === 'ended' ? <PhoneOff className="h-7 w-7 lg:h-10 lg:w-10" />
          : phase === 'speaking' ? <Bars /> : <Mic className="h-7 w-7 lg:h-10 lg:w-10" />}
      </span>
    </div>
  );
}

function Bars() {
  return (
    <span className="flex h-7 items-center gap-1 lg:h-10 lg:gap-1.5">
      {[0, 150, 300, 100].map((delay, i) => (
        <span key={i} className="w-1.5 rounded-full bg-white lg:w-2 motion-safe:animate-pulse" style={{ animationDelay: `${delay}ms`, height: `${[50, 100, 75, 40][i]}%` }} />
      ))}
    </span>
  );
}

function VideoPanel({ video, onClose, onAsk, onPlay, onTime }: {
  video: NonNullable<CallState['video']>; onClose: (watched: boolean) => void; onAsk: () => void; onPlay: () => void; onTime: (seconds: number) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const done = useRef(onClose);
  done.current = onClose;
  const time = useRef(onTime);
  time.current = onTime;
  const { paused } = video;
  const played = useRef(false);
  useEffect(() => {
    if (!paused && !played.current) return; // it starts by itself
    played.current = true;
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: paused ? 'pauseVideo' : 'playVideo', args: [] }), '*');
  }, [paused]);

  // YouTube tells the page when the video ends; then the tutor comes back.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin) || e.source !== frame.current?.contentWindow) return;
      try {
        const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        const state = d?.event === 'onStateChange' ? d.info : d?.info?.playerState;
        if (typeof d?.info?.currentTime === 'number') time.current(d.info.currentTime);
        if (state === 0) done.current(true);
      } catch { /* not a player message */ }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const listen = useCallback(() => {
    const ask = () => frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
    ask();
    window.setTimeout(ask, 1000);
  }, []);

  return (
    <div className="w-full">
      <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
        <iframe
          ref={frame} onLoad={listen} src={embedUrl(video.videoId, window.location.origin)} title={video.title || 'Educational video'}
          className="h-full w-full" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture" allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <p className="mt-2 line-clamp-1 text-sm font-medium">{video.title}</p>
      <p className="text-xs text-muted-foreground">{video.channel}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {paused
          ? <Button type="button" size="sm" className="gap-1.5" onClick={onPlay}><Play className="h-3.5 w-3.5" /> Keep watching</Button>
          : <Button type="button" size="sm" className="gap-1.5" onClick={onAsk}><Hand className="h-3.5 w-3.5" /> Pause and ask</Button>}
        <Button type="button" size="sm" variant="outline" onClick={() => onClose(true)}>I’ve watched it, go through it with me</Button>
        <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => onClose(false)}><X className="h-3.5 w-3.5" /> Close video</Button>
      </div>
    </div>
  );
}
