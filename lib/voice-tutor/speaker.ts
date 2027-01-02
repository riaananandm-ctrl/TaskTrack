import { heardPart } from './reply';

/**
 * Speaks sentences in order, and can stop within a few milliseconds when the student
 * cuts in. Uses the Heart voice (public/voice/voice-worker.js) on devices whose
 * graphics chip can run it, and the device's built-in voice on the rest.
 */

interface Line {
  id: number;
  text: string;
  /** Something to do at this point instead of talking, such as drawing. */
  act?: () => void;
  audio?: AudioBuffer | null; // null: the voice could not make it
}

export type VoiceKind = 'heart' | 'device';

/** Phones and tablets: the Heart voice needs more memory than their browsers allow a page. */
export function isHandheld(nav: { userAgent: string; maxTouchPoints?: number }): boolean {
  return /iPhone|iPad|iPod|Android/i.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1);
}

/** The Heart voice needs a computer with WebGPU; without it speech is too slow for a call. */
export async function canUseHeart(): Promise<boolean> {
  if (isHandheld(navigator)) return false;
  try {
    const gpu = (navigator as { gpu?: { requestAdapter(): Promise<object | null> } }).gpu;
    const adapter = await gpu?.requestAdapter();
    return !!adapter && typeof Worker !== 'undefined';
  } catch {
    return false;
  }
}

// The loaded voice is kept between calls, so only the first call waits.
let heart: Worker | null = null;
let heartReady: Promise<Worker> | null = null;
const progressListeners = new Set<(v: number) => void>();

export function loadHeart(onProgress: (v: number) => void): Promise<Worker> {
  progressListeners.add(onProgress);
  heartReady ??= new Promise<Worker>((resolve, reject) => {
    const worker = new Worker('/voice/voice-worker.js', { type: 'module' });
    const failed = (message: string) => {
      worker.terminate();
      heart = null;
      heartReady = null;
      reject(new Error(message));
    };
    worker.onerror = (e) => failed(e.message || 'voice worker failed');
    worker.addEventListener('message', ({ data }) => {
      if (data.type === 'progress') progressListeners.forEach((f) => f(data.value));
      if (data.type === 'ready') { heart = worker; resolve(worker); }
      if (data.type === 'failed') failed(data.message);
    });
    worker.postMessage({ type: 'load' });
  });
  return heartReady.finally(() => progressListeners.delete(onProgress));
}

/** The nicest built-in voices first; all are female, like Heart. */
const NICE_VOICES = [
  /(ava|zoe|allison|samantha|joelle|serena|kate).*(premium|enhanced)/i, /(ava|aria|jenny|emma|sonia).*natural/i,
  /google us english/i, /google uk english female/i, /^(ava|samantha|serena|karen|moira|tessa)\b/i, /zira|hazel|susan|female/i,
];

export function pickVoice<V extends { name: string; lang: string; default?: boolean }>(all: V[]): V | undefined {
  const voices = all.filter((v) => /^en\b/i.test(v.lang.replace('_', '-')));
  for (const nice of NICE_VOICES) {
    const found = voices.find((v) => nice.test(v.name));
    if (found) return found;
  }
  return voices.find((v) => v.default) ?? voices[0];
}

/** Longest silence while a sentence is being made, before using the built-in voice for it. */
const TOO_LONG_MS = 4500;
/** After this many slow sentences in a row the device can't keep up. */
const TOO_MANY_SLOW = 3;

let nextId = 1;

export class Speaker {
  kind: VoiceKind = 'device';
  /** Called when everything queued has been said. */
  onIdle: () => void = () => {};
  onStart: () => void = () => {};
  /** This device can't make the good voice fast enough. */
  onTooSlow: () => void = () => {};

  private queue: Line[] = [];
  private said: string[] = [];
  private paused = false;
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  /** Kept so the browser can't throw it away mid-sentence and forget to say it ended. */
  private utterance: SpeechSynthesisUtterance | null = null;
  private watchdog: number | null = null;
  private waiting: number | null = null;
  private slow = 0;
  private current: Line | null = null;
  private gain: GainNode;
  private onAudio = ({ data }: MessageEvent) => {
    if (data.type !== 'audio') return;
    const line = this.queue.find((l) => l.id === data.id);
    if (!line || line.audio !== undefined) return;
    if (data.samples?.length) {
      const buffer = this.ctx.createBuffer(1, data.samples.length, data.rate);
      buffer.copyToChannel(data.samples, 0);
      line.audio = buffer;
    } else {
      line.audio = null;
    }
    this.next();
  };

  constructor(private ctx: AudioContext) {
    // Phones only let a page talk if its first words come from a tap, so use this one.
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.getVoices();
      const silent = new SpeechSynthesisUtterance(' ');
      silent.volume = 0;
      speechSynthesis.speak(silent);
    }
    this.gain = ctx.createGain();
    this.gain.connect(ctx.destination);
  }

  useHeart() {
    if (!heart || this.kind === 'heart') return;
    this.kind = 'heart';
    heart.addEventListener('message', this.onAudio);
  }

  get busy() { return !!this.current || this.queue.length > 0; }

  /** Everything the student has been able to hear since the last `clear`, for echo checks. */
  get saying(): string { return [...this.said, this.current?.text ?? this.queue.find((l) => !l.act)?.text ?? ''].join(' ').trim(); }

  say(text: string) {
    const line: Line = { id: nextId++, text };
    this.queue.push(line);
    if (this.kind === 'heart') heart?.postMessage({ type: 'say', id: line.id, text });
    this.next();
  }

  /** Do something once everything before it has been said. */
  then(act: () => void) {
    this.queue.push({ id: nextId++, text: '', act });
    this.next();
  }

  /** Quieter while we check whether the student is really speaking. */
  duck(on: boolean) { this.gain.gain.setTargetAtTime(on ? 0.15 : 1, this.ctx.currentTime, 0.03); }

  /** Stop now, but remember the place in case it was only a noise. */
  pause() {
    if (this.paused) return;
    this.paused = true;
    if (this.current) {
      this.heardFraction = this.fraction();
      this.queue.unshift(this.current);
      this.current = null;
      this.halt();
    }
  }
  private heardFraction = 0;

  /** Carry on from where the sentence stopped (a built-in voice starts it again). */
  resume() {
    this.paused = false;
    this.duck(false);
    if (this.busy) this.next(); else this.onIdle();
  }

  /** What was heard of this turn: whole sentences plus part of the one in progress. */
  heard(): string {
    const line = this.current ?? (this.paused ? this.queue[0] : null);
    const part = line ? heardPart(line.text, this.current ? this.fraction() : this.heardFraction) : '';
    return [...this.said, part].join(' ').trim();
  }

  /** Forget everything queued and get ready for a new turn. */
  clear() {
    if (this.kind === 'heart') heart?.postMessage({ type: 'cancel', ids: this.queue.filter((l) => l.audio === undefined && !l.act).map((l) => l.id) });
    this.queue = [];
    this.current = null;
    this.halt();
    this.said = [];
    this.heardFraction = 0;
    this.paused = false;
    this.duck(false);
  }

  close() {
    this.clear();
    heart?.removeEventListener('message', this.onAudio);
  }

  private fraction(): number {
    if (!this.current) return 0;
    const seconds = this.current.audio?.duration ?? this.current.text.length / 14;
    return Math.min((this.ctx.currentTime - this.startedAt) / seconds, 1);
  }

  private stopWaiting() {
    if (this.waiting !== null) window.clearTimeout(this.waiting);
    this.waiting = null;
  }

  private tooSlow(line: Line) {
    if (this.paused || this.current || this.queue[0] !== line || line.audio !== undefined) return;
    this.slow++;
    if (this.slow >= TOO_MANY_SLOW) {
      heart?.postMessage({ type: 'cancel', ids: this.queue.filter((l) => l.audio === undefined && !l.act).map((l) => l.id) });
      heart?.removeEventListener('message', this.onAudio);
      this.kind = 'device';
      this.onTooSlow();
    } else {
      heart?.postMessage({ type: 'cancel', ids: [line.id] });
      line.audio = null;
    }
    this.next();
  }

  private halt() {
    this.stopWaiting();
    if (this.source) {
      this.source.onended = null;
      try { this.source.stop(); } catch { /* already stopped */ }
      this.source = null;
    }
    if (this.watchdog !== null) window.clearTimeout(this.watchdog);
    this.watchdog = null;
    this.utterance = null;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }

  private next() {
    if (this.paused || this.current || !this.queue.length) return;
    const line = this.queue[0];
    if (line.act) {
      this.queue.shift();
      line.act();
      if (this.queue.length) this.next(); else this.onIdle();
      return;
    }
    if (this.kind === 'heart' && line.audio === undefined) { // still being made
      this.waiting ??= window.setTimeout(() => { this.waiting = null; this.tooSlow(line); }, TOO_LONG_MS);
      return;
    }
    this.stopWaiting();
    if (line.audio) this.slow = 0;
    this.queue.shift();
    this.current = line;
    // A moment before the place it stopped, so no word is lost.
    const from = line.audio ? Math.max(this.heardFraction * line.audio.duration - 0.25, 0) : 0;
    this.heardFraction = 0;
    this.startedAt = this.ctx.currentTime - from;
    this.onStart();
    const finished = () => {
      if (this.current !== line) return;
      if (this.watchdog !== null) window.clearTimeout(this.watchdog);
      this.watchdog = null;
      this.current = null;
      this.source = null;
      this.said.push(line.text);
      if (this.queue.length) this.next(); else this.onIdle();
    };
    if (line.audio) {
      const source = this.ctx.createBufferSource();
      source.buffer = line.audio;
      source.connect(this.gain);
      source.onended = finished;
      source.start(0, from);
      this.source = source;
    } else if (typeof speechSynthesis !== 'undefined') {
      const u = new SpeechSynthesisUtterance(line.text);
      const best = pickVoice(speechSynthesis.getVoices());
      if (best) u.voice = best;
      u.lang = best?.lang ?? 'en-US';
      this.utterance = u;
      // An old sentence that was stopped must not end the new one.
      u.onend = u.onerror = () => { if (this.utterance === u) finished(); };
      // Some browsers never say a sentence ended, which would leave the call stuck.
      this.watchdog = window.setTimeout(() => { if (this.utterance === u) finished(); }, 4000 + line.text.length * 130);
      speechSynthesis.speak(u);
    } else {
      window.setTimeout(finished, line.text.length * 60);
    }
  }
}
