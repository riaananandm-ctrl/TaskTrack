// Makes a clip easier on the ear, the same way Sidekick does: trims the silence the
// voice adds at each end, softens harsh "s" sounds and evens out the loudness.

/** Broken output (seen with the half-size voice on some chips) must never be played. */
export function isBroken(samples) {
  if (!samples || samples.length < 1200) return true;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    if (!Number.isFinite(v)) return true;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  return peak < 0.02;
}

export function polish(input, rate = 24000) {
  let first = 0;
  let last = input.length - 1;
  while (first < input.length && Math.abs(input[first]) <= 0.01) first++;
  while (last > first && Math.abs(input[last]) <= 0.01) last--;
  if (first >= last) return input;
  const out = input.slice(Math.max(0, first - Math.round(rate * 0.06)), Math.min(input.length, last + Math.round(rate * 0.22)));

  // De-esser: what is left after a 5 kHz low-pass is the hiss; hold it under a limit.
  const half = 20;
  const cutoff = 5000 / rate;
  const taps = [];
  for (let n = -half; n <= half; n++) {
    const sinc = n === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * n) / (Math.PI * n);
    taps.push(sinc * (0.54 + 0.46 * Math.cos((Math.PI * n) / half)));
  }
  const sum = taps.reduce((a, b) => a + b, 0);
  const x = new Float32Array(out.length + 2 * half);
  x.set(out, half);
  const limit = 0.07;
  const attack = 1 - Math.exp(-1 / (0.001 * rate));
  const release = 1 - Math.exp(-1 / (0.03 * rate));
  let envelope = 0;
  for (let i = 0; i < out.length; i++) {
    let low = 0;
    for (let k = 0; k <= 2 * half; k++) low += (taps[k] / sum) * x[i + k];
    const hiss = out[i] - low;
    const size = Math.abs(hiss);
    envelope += (size - envelope) * (size > envelope ? attack : release);
    if (envelope > limit) out[i] = low + (hiss * limit) / envelope;
  }

  // The same loudness for every sentence, never clipping.
  let energy = 0;
  let count = 0;
  let peak = 0;
  for (const v of out) {
    const a = Math.abs(v);
    if (a > 0.01) { energy += v * v; count++; }
    if (a > peak) peak = a;
  }
  const gain = Math.min(0.1 / Math.sqrt(energy / Math.max(count, 1)), 0.95 / peak, 2);
  const fade = Math.min(120, out.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] *= gain;
  for (let i = 0; i < fade; i++) { out[i] *= i / fade; out[out.length - 1 - i] *= i / fade; }
  return out;
}
