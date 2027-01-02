import { BOARD_COMMANDS } from './board';

/**
 * Turns the tutor's reply, which arrives a few letters at a time, into things to do:
 * a sentence to say, something to draw on the whiteboard, or a video to find. Sentences come out as soon
 * as they are complete, so the tutor starts talking before the reply is finished.
 */
export type ReplyPart =
  | { type: 'say'; text: string }
  | { type: 'draw'; command: string; args: string }
  | { type: 'video'; query: string };

/** Stage directions such as "(Wait for you to answer.)", which must never be read out. */
const ASIDE = /\(\s*(?:I.ll |I will )?(?:wait|paus|smil|laugh|chuckl|nod|sigh|point|draw|give it a (?:try|go)|take your time)[^()]*(?:\)|$)|^\s*\)/gi;

/** "Which two numbers? Right, 3 and 4." The student never got to answer. */
const OWN_ANSWER = /^(?:right|exactly|yes|yep|correct|great|perfect|nice|well done|good job|that.s (?:right|it|correct)|you got it)\b/i;

const DRAWS = new RegExp(`^(?:${BOARD_COMMANDS})$`);

const ONLY_DREW = 'There, it’s on the board. Which part should we go through first?';
const ONLY_VIDEO = 'Let me find you a good video for that.';
const NOTHING = 'Sorry, I lost my train of thought. Could you say that again?';

/**
 * Making a sentence takes the voice more than half as long as saying it, so long ones are
 * made in parts: short at first, longer once there is talking to cover the wait.
 */
const FIRST_CHUNK = 28;
const partLength = (spoken: number) => (spoken === 0 ? FIRST_CHUNK : spoken === 1 ? 70 : 110);
/** Places a sentence can be split without sounding odd. */
const PAUSES = /[,;:](?=\s)|\u2014|\s\u2013(?=\s)|\s(?=(?:because|which|while|when|where|but|so|and|until|unless|since)\s)/g;
const ABBREVIATION = /(?:\b(?:e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|Prof|St|approx|no|fig)|\b[A-Z])\.$/i;

export class ReplyReader {
  private buffer = '';
  private spoken = 0;
  private asked = false;
  /** The tutor started answering its own question: ignore the rest. */
  private over = false;
  private drew = false;
  private foundVideo = false;

  push(delta: string): ReplyPart[] {
    if (this.over) return [];
    this.buffer += delta;
    return this.read(false);
  }

  /** The reply has all arrived. A call must never go silent, so a reply without words gets some. */
  end(): ReplyPart[] {
    const out = this.read(true);
    if (!this.spoken) {
      this.spoken = 1;
      out.push({ type: 'say', text: this.foundVideo ? ONLY_VIDEO : this.drew ? ONLY_DREW : NOTHING });
    }
    return out;
  }

  private read(final: boolean): ReplyPart[] {
    const out: ReplyPart[] = [];
    while (this.buffer) {
      const open = this.buffer.indexOf('[[');
      if (open === 0) {
        const close = this.buffer.indexOf(']]');
        if (close < 0) {
          // Unfinished: wait for the rest, or drop it if the reply ended here.
          if (final) this.buffer = '';
          break;
        }
        const part = readMarker(this.buffer.slice(2, close));
        const after = this.buffer.slice(close + 2).trimStart();
        const pointing = part?.type === 'draw' && part.command === 'highlight';
        if (pointing && !after && !final) break; // the next word decides
        if (part) out.push(part);
        if (part?.type === 'draw' && part.command !== 'clear') this.drew = true;
        if (part?.type === 'video') this.foundVideo = true;
        // "[[highlight: chlorophyll]] absorbs light": the highlighted word belongs to the sentence.
        this.buffer = pointing && /^\p{Ll}/u.test(after) && /^\p{L}[\p{L}\s'-]*$/u.test(part.args) ? `${part.args} ${after}` : after;
        continue;
      }
      const speech = open > 0 ? this.buffer.slice(0, open) : this.buffer;
      const complete = final || open > 0;
      const cut = sentenceEnd(speech, complete, this.spoken);
      if (cut <= 0) break;
      const text = tidy(speech.slice(0, cut));
      this.buffer = this.buffer.slice(cut).trimStart();
      if (text) {
        if (this.asked && OWN_ANSWER.test(text)) {
          this.over = true;
          this.buffer = '';
          break;
        }
        this.asked = /\?["'”’)]*$/.test(text);
        out.push({ type: 'say', text });
        this.spoken++;
      }
    }
    return out;
  }
}

function readMarker(inside: string): ReplyPart | null {
  const m = /^\s*([a-z]+)\s*(?::\s*([\s\S]*))?$/i.exec(inside);
  if (!m) return null;
  const command = m[1].toLowerCase();
  const args = (m[2] ?? '').replace(/\s+/g, ' ').trim();
  if (command === 'video') return args ? { type: 'video', query: args.slice(0, 120) } : null;
  if (!DRAWS.test(command) || (!args && command !== 'clear')) return null;
  return { type: 'draw', command, args: args.slice(0, 2000) };
}

/** Where the first sayable piece of `s` ends, or 0 to wait for more. */
function sentenceEnd(s: string, complete: boolean, spoken: number): number {
  const stop = /[.!?\u2026]+["'\u201d\u2019)]*(?=\s)|[!?]+(?=[A-Z])|\n+/g;
  let m: RegExpExecArray | null;
  while ((m = stop.exec(s))) {
    const end = m.index + m[0].length;
    const piece = s.slice(0, end);
    if (!piece.trim()) continue;
    if (m[0] === '.' && (ABBREVIATION.test(piece) || /(?:^|\n)\s*\d+\.$/.test(piece))) continue;
    if (piece.trim().length < 4 && !complete) continue;
    return partEnd(piece, spoken) || end;
  }
  // A single "[" at the end may be the start of a marker.
  return partEnd(s, spoken) || (complete ? s.length : 0);
}

/** Where to split something too long to voice in one go, or 0 to keep it whole. */
function partEnd(s: string, spoken: number): number {
  const limit = partLength(spoken);
  if (s.trim().length <= limit * 1.3) return 0;
  let best = 0;
  PAUSES.lastIndex = 0;
  for (let m = PAUSES.exec(s); m; m = PAUSES.exec(s)) {
    const at = m.index + m[0].length;
    if (at < (m[0].trim() ? 10 : 18)) continue;
    if (s.length - at < 15) break;
    if (best && at > limit) break;
    best = at;
    if (spoken === 0 || at > limit) break;
  }
  return best;
}

function tidy(text: string): string {
  return text.replace(ASIDE, '').replace(/\*+|`+|^#+\s*/gm, '').replace(/^\s*[-•]\s+/, '').replace(/\s+/g, ' ').trim();
}

/** The part of a sentence that was heard when it stopped after `fraction` of its length. */
export function heardPart(text: string, fraction: number): string {
  if (fraction >= 0.95) return text;
  const all = text.split(' ');
  return all.slice(0, Math.floor(all.length * Math.max(fraction, 0))).join(' ');
}

/** The speech model invents words in long silences, so keep only half a second of the pause at the end. */
export function dropSilence(samples: Float32Array, silenceMs: number, rate = 16000): Float32Array {
  const extra = Math.floor((Math.max(silenceMs - 500, 0) / 1000) * rate);
  return samples.slice(0, Math.max(samples.length - extra, Math.min(samples.length, rate / 2)));
}

/** Turns a quiet or far-away voice up, so the speech model hears it clearly. */
export function louder(samples: Float32Array): Float32Array {
  // The loudest moments, ignoring a single click or knock.
  const peaks: number[] = [];
  for (let i = 0; i < samples.length; i += 320) {
    let peak = 0;
    for (let j = i; j < Math.min(i + 320, samples.length); j++) peak = Math.max(peak, Math.abs(samples[j]));
    peaks.push(peak);
  }
  peaks.sort((a, b) => a - b);
  const loud = peaks[Math.floor(peaks.length * 0.95)] ?? 0;
  const gain = loud > 0.002 ? Math.min(0.6 / loud, 12) : 1;
  return gain > 1.2 ? samples.map((v) => Math.max(-1, Math.min(1, v * gain))) : samples;
}

/** 0 to 1, on the scale ears use, so a normal voice fills about half the meter. */
export function loudness(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  const db = 10 * Math.log10(sum / Math.max(frame.length, 1) + 1e-10);
  return Math.max(0, Math.min(1, (db + 60) / 50));
}

/** 16-bit mono WAV, the format the speech model reads. */
export function toWav(samples: Float32Array, rate = 16000): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const word = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)); };
  word(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  word(36, 'data'); view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

/** A topic to learn starts with a video. Homework or a request for a quiz starts with talking. */
export function startsWithVideo(topic: string): boolean {
  return topic.length > 2 && !/\b(?:quiz|test|homework|question|problem|help|essay|paragraph|assignment|ia|ee|tok|cas)\b|[=?]/i.test(topic);
}
