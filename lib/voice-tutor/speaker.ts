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

/** The Heart voice needs WebGPU; without it speech is too slow for a call. */
export async function canUseHeart(): Promise<boolean> {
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

let nextId = 1;

export class Speaker {
  kind: VoiceKind = 'device';
  /** Called when everything queued has been said. */
  onIdle: () => void = () => {};
  onStart: () => void = () => {};

  private queue: Line[] = [];
  private said: string[] = [];
  private paused = false;
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private current: Line | null = null;
  private gain: GainNode;
  private onAudio = ({ data }: MessageEvent) => {
    if (data.type !== 'audio') return;
    const line = this.queue.find((l) => l.id === data.id);
    if (!line) return;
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
    this.gain = ctx.createGain();
    this.gain.connect(ctx.destination);
  }

  useHeart() {
    if (!heart) return;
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

  /** Carry on, starting the unfinished sentence again. */
  resume() {
    this.paused = false;
    this.heardFraction = 0;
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
    if (this.kind === 'heart') heart?.postMessage({ type: 'cancel', ids: this.queue.filter((l) => l.audio === undefined).map((l) => l.id) });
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

  private halt() {
    if (this.source) {
      this.source.onended = null;
      try { this.source.stop(); } catch { /* already stopped */ }
      this.source = null;
    }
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
    if (this.kind === 'heart' && line.audio === undefined) return; // still being made
    this.queue.shift();
    this.current = line;
    this.startedAt = this.ctx.currentTime;
    this.onStart();
    const finished = () => {
      if (this.current !== line) return;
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
      source.start();
      this.source = source;
    } else if (typeof speechSynthesis !== 'undefined') {
      const u = new SpeechSynthesisUtterance(line.text);
      const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
      const best = voices.find((v) => /natural|premium|enhanced|samantha|google us/i.test(v.name)) ?? voices.find((v) => v.default) ?? voices[0];
      if (best) u.voice = best;
      u.lang = best?.lang ?? 'en-US';
      u.onend = finished;
      u.onerror = finished;
      speechSynthesis.speak(u);
    } else {
      window.setTimeout(finished, line.text.length * 60);
    }
  }
}
