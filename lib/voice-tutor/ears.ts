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
}

export interface Ears {
  listen(on: boolean): Promise<void>;
  /** Be harder to interrupt by accident while the tutor is talking. */
  tutorTalking(on: boolean): void;
  close(): void;
}

export async function openEars(stream: MediaStream, ctx: AudioContext, events: EarsEvents): Promise<Ears> {
  await script('/voice/ort.wasm.min.js');
  await script('/voice/vad.min.js');
  const vad = await (window as unknown as { vad: VadGlobal }).vad.MicVAD.new({
    model: 'v5',
    audioContext: ctx,
    baseAssetPath: '/voice/',
    onnxWASMBasePath: ORT_WASM,
    getStream: async () => stream,
    // Keep the same microphone when paused; muting is done on its track.
    pauseStream: async () => {},
    resumeStream: async () => stream,
    ...QUIET,
    redemptionMs: 800,
    preSpeechPadMs: 400,
    startOnLoad: false,
    onSpeechStart: events.onSound,
    onSpeechRealStart: events.onSpeech,
    onVADMisfire: events.onFalseAlarm,
    onSpeechEnd: events.onFinished,
  });
  return {
    async listen(on) {
      stream.getAudioTracks().forEach((t) => { t.enabled = on; });
      await (on ? vad.start() : vad.pause());
    },
    tutorTalking(on) { vad.setOptions(on ? TALKING : QUIET); },
    close() {
      stream.getTracks().forEach((t) => t.stop());
      void vad.destroy().catch(() => {});
    },
  };
}

const QUIET = { positiveSpeechThreshold: 0.5, negativeSpeechThreshold: 0.35, minSpeechMs: 200 };
const TALKING = { positiveSpeechThreshold: 0.75, negativeSpeechThreshold: 0.5, minSpeechMs: 320 };
