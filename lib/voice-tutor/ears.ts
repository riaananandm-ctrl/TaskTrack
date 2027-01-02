import { dropSilence, loudness } from './reply';

/**
 * Notices when the student starts and stops talking (Silero voice detector, running
 * in the browser). Sound only leaves the device after someone has really spoken.
 */

interface MicVad {
  start(): Promise<void>;
  pause(): Promise<void>;
  destroy(): Promise<void>;
  setOptions(o: Record<string, number>): void;
}
interface VadGlobal { MicVAD: { 'new'(options: Record<string, unknown>): Promise<MicVad> } }

const ORT_WASM = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';

function script(src: string): Promise<void> {
  if (document.querySelector(`script[data-voice="${src}"][data-ready]`)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.dataset.voice = src;
    el.onload = () => { el.dataset.ready = '1'; resolve(); };
    el.onerror = () => { el.remove(); reject(new Error(`could not load ${src}`)); };
    document.head.appendChild(el);
  });
}

export interface EarsEvents {
  /** Maybe a voice. */
  onSound(): void;
  /** Definitely a voice. */
  onSpeech(): void;
  /** It was only a noise. */
  onFalseAlarm(): void;
  /** They finished talking: 16 kHz samples. */
  onFinished(samples: Float32Array): void;
  /** They have paused, and it will count as finished soon (false: they carried on). */
  onPausing(on: boolean): void;
  /** How loud the microphone is, 0 to 1, many times a second. */
  onLevel(level: number): void;
}

/** This much silence and the tutor looks at what was said. A finished thought gets an answer straight away. */
export const FINISHED_AFTER_MS = 1000;
/** Stopped in the middle of a sentence: give them this much longer to carry on. */
export const THINKING_TIME_MS = 2000;
/** Send a very long turn before it outgrows what the server accepts. */
const LONGEST_TURN_MS = 50_000;

export interface Ears {
  /** Don't wait for the pause: they said they are done. */
  finish(): Promise<void>;
  listen(on: boolean): Promise<void>;
  /** Be harder to interrupt by accident while the tutor is talking. */
  tutorTalking(on: boolean): void;
  /** The microphone keeps picking up the tutor: need a clearer, longer voice to interrupt. */
  hearsItself(): void;
  /** Still hearing the tutor: don't listen at all while the tutor talks. */
  takeTurns(): void;
  close(): void;
}

export async function openEars(stream: MediaStream, ctx: AudioContext, events: EarsEvents): Promise<Ears> {
  await script('/voice/ort.wasm.min.js');
  await script('/voice/vad.min.js');
  let talkingSince = 0; // 0: nobody is talking
  let lastVoice = 0;
  let pausing = false;
  const setPausing = (on: boolean) => { if (pausing !== on) { pausing = on; events.onPausing(on); } };
  const vad: MicVad = await (window as unknown as { vad: VadGlobal }).vad.MicVAD.new({
    model: 'v5',
    audioContext: ctx,
    baseAssetPath: '/voice/',
    onnxWASMBasePath: ORT_WASM,
    getStream: async () => stream,
    // Keep the same microphone when paused; muting is done on its track.
    pauseStream: async () => {},
    resumeStream: async () => stream,
    ...QUIET,
    redemptionMs: FINISHED_AFTER_MS,
    submitUserSpeechOnPause: true,
    preSpeechPadMs: 400,
    startOnLoad: false,
    onFrameProcessed: ({ isSpeech }: { isSpeech: number }, frame?: Float32Array) => {
      const now = performance.now();
      if (frame) events.onLevel(loudness(frame));
      if (!talkingSince) return;
      if (isSpeech > QUIET.positiveSpeechThreshold) lastVoice = now;
      setPausing(now - lastVoice > 500);
      if (now - talkingSince > LONGEST_TURN_MS) { talkingSince = now; void finish(); }
    },
    onSpeechStart: () => { talkingSince = lastVoice = performance.now(); events.onSound(); },
    onSpeechRealStart: events.onSpeech,
    onVADMisfire: () => { talkingSince = 0; setPausing(false); events.onFalseAlarm(); },
    onSpeechEnd: (samples: Float32Array) => {
      const silence = performance.now() - lastVoice;
      talkingSince = 0;
      setPausing(false);
      events.onFinished(dropSilence(samples, silence));
    },
  });
  const finish = async () => { await vad.pause(); if (listening) await vad.start(); };
  let strict = TALKING;
  let talking = false;
  let turns = false;
  let listening = false;
  const openMic = () => stream.getAudioTracks().forEach((t) => { t.enabled = listening && !(turns && talking); });
  return {
    finish,
    async listen(on) {
      listening = on;
      openMic();
      await (on ? vad.start() : vad.pause());
    },
    tutorTalking(on) { talking = on; openMic(); vad.setOptions(on ? strict : QUIET); },
    hearsItself() { strict = ECHOEY; if (talking) vad.setOptions(strict); },
    takeTurns() { turns = true; openMic(); },
    close() {
      stream.getTracks().forEach((t) => t.stop());
      void vad.destroy().catch(() => {});
    },
  };
}

// Kept close together: background noise that hovers between the two would stop a turn from ever ending.
const QUIET = { positiveSpeechThreshold: 0.45, negativeSpeechThreshold: 0.4, minSpeechMs: 200 };
const TALKING = { positiveSpeechThreshold: 0.75, negativeSpeechThreshold: 0.6, minSpeechMs: 320 };
const ECHOEY = { positiveSpeechThreshold: 0.88, negativeSpeechThreshold: 0.65, minSpeechMs: 550 };
