// The tutor's voice: Sidekick's "Heart" (Kokoro-82M, Apache-2.0), running on the
// student's own graphics chip, so what the tutor says is never sent to a voice company.
// The voice (about 330 MB) downloads once and the browser keeps it.
import { KokoroTTS } from './kokoro.web.js';
import { phonemize, setLexicon } from './kokoro-g2p.js';
import { SCHOOL_WORDS, sayForSchool } from './school-words.js';
import { isBroken, polish } from './polish.js';

const VOICE = 'af_heart';
const VOICE_FILE = `https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/${VOICE}.bin`;
/** Relaxed talking. At 1 the voice rushes short answers. */
const SPEED = 0.94;
let tts = null;

// Kokoro picks a row of the voice by sentence length, and the rows for short sentences
// rush. Like Sidekick, read 100 rows further on, so short answers sound relaxed.
const realFetch = self.fetch.bind(self);
self.fetch = async (input, init) => {
  const res = await realFetch(input, init);
  if ((typeof input === 'string' ? input : input?.url) !== VOICE_FILE || !res.ok) return res;
  const rows = new Float32Array(await res.arrayBuffer());
  const last = rows.length / 256 - 1;
  const shifted = new Float32Array(rows.length);
  for (let r = 0; r <= last; r++) {
    const from = Math.min(r + 100, last) * 256;
    shifted.set(rows.subarray(from, from + 256), r * 256);
  }
  return new Response(shifted.buffer);
};

async function load() {
  // Drop any copy of the voice kept without the change above.
  await caches.open('kokoro-voices').then((c) => c.delete(VOICE_FILE)).catch(() => {});
  const files = {};
  const report = (p) => {
    if (p.status !== 'progress' || !p.total) return;
    files[p.file] = [p.loaded, p.total];
    const all = Object.values(files);
    const loaded = all.reduce((s, f) => s + f[0], 0);
    const total = Math.max(all.reduce((s, f) => s + f[1], 0), 326e6);
    postMessage({ type: 'progress', value: Math.min(loaded / total, 0.99) });
  };
  const [engine, lexicon] = await Promise.all([
    KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'webgpu', progress_callback: report }),
    fetch('./kokoro-lexicon.json').then((r) => { if (!r.ok) throw new Error('dictionary'); return r.json(); }),
  ]);
  setLexicon({ ...lexicon, ...SCHOOL_WORDS });
  tts = engine;
  // The first sentence is slow while the chip warms up, so say one nobody hears. Then
  // time another: a voice slower than talking would leave gaps, so use the basic one.
  // A busy laptop is often slow for a few seconds after loading, so give it several tries.
  await say('Okay, are you ready to start?');
  const giveUpAt = performance.now() + 20000;
  for (let tries = 0; tries < 5; tries++) {
    const began = performance.now();
    const test = await say('Think of it like water moving through a pipe.');
    if ((performance.now() - began) / 1000 <= (test.samples.length / test.rate) * 0.8) return;
    if (performance.now() > giveUpAt) break;
  }
  throw new Error('too slow');
}

async function say(text) {
  const phonemes = phonemize(sayForSchool(text));
  if (!phonemes) return null;
  const { input_ids } = tts.tokenizer(phonemes, { truncation: true });
  for (let tries = 0; tries < 2; tries++) {
    const audio = await tts.generate_from_ids(input_ids, { voice: VOICE, speed: SPEED });
    if (!isBroken(audio.audio)) return { samples: polish(audio.audio, audio.sampling_rate), rate: audio.sampling_rate };
  }
  throw new Error('broken audio');
}

// One sentence at a time, in order. A cancelled sentence is skipped.
const cancelled = new Set();
let line = Promise.resolve();
onmessage = ({ data }) => {
  if (data.type === 'load') {
    load().then(() => postMessage({ type: 'ready' }), (e) => postMessage({ type: 'failed', message: String(e?.message ?? e) }));
  } else if (data.type === 'cancel') {
    for (const id of data.ids) cancelled.add(id);
  } else if (data.type === 'say') {
    line = line.then(async () => {
      if (cancelled.delete(data.id)) return;
      try {
        const out = await say(data.text);
        postMessage({ type: 'audio', id: data.id, samples: out?.samples ?? null, rate: out?.rate ?? 24000 }, out ? [out.samples.buffer] : []);
      } catch (e) {
        postMessage({ type: 'audio', id: data.id, samples: null, rate: 24000, error: String(e?.message ?? e) });
      }
    });
  }
};
