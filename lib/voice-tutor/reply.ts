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

/** The first sentence may start at a comma once this long, so there is less waiting. */
const FIRST_CHUNK = 28;
const LONG_SENTENCE = 220;
const ABBREVIATION = /(?:\b(?:e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|Prof|St|approx|no|fig)|\b[A-Z])\.$/i;

export class ReplyReader {
  private buffer = '';
  private spoke = false;
  private asked = false;
  /** The tutor started answering its own question: ignore the rest. */
  private over = false;

  push(delta: string): ReplyPart[] {
    if (this.over) return [];
    this.buffer += delta;
    return this.read(false);
  }

  end(): ReplyPart[] {
    return this.read(true);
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
        if (part) out.push(part);
        this.buffer = this.buffer.slice(close + 2).trimStart();
        continue;
      }
      const speech = open > 0 ? this.buffer.slice(0, open) : this.buffer;
      const complete = final || open > 0;
      const cut = sentenceEnd(speech, complete, this.spoke);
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
        this.spoke = true;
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
function sentenceEnd(s: string, complete: boolean, spoke: boolean): number {
  const stop = /[.!?…]+["'”’)]*(?=\s)|[!?]+(?=[A-Z])|\n+/g;
  let m: RegExpExecArray | null;
  while ((m = stop.exec(s))) {
    const end = m.index + m[0].length;
    const piece = s.slice(0, end);
    if (!piece.trim()) continue;
    if (m[0] === '.' && (ABBREVIATION.test(piece) || /(?:^|\n)\s*\d+\.$/.test(piece))) continue;
    if (piece.trim().length < 4 && !complete) continue;
    return end;
  }
  // A single "[" at the end may be the start of a marker.
  if (complete) return s.length;
  const limit = spoke ? LONG_SENTENCE : FIRST_CHUNK;
  if (s.length > limit) {
    const comma = /[,;:](?=\s)|—|\s–(?=\s)/g;
    comma.lastIndex = spoke ? Math.floor(limit / 2) : 10;
    const c = comma.exec(s);
    if (c) return c.index + c[0].length;
  }
  return 0;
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
