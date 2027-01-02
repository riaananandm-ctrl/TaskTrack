import { supabase } from '@/lib/supabase/client';
import { announceCreditsChanged } from '@/lib/ai-credits';
import { findVideo } from '@/lib/videos';
import { besidePicture, draw, EMPTY_BOARD, needsNewPage, type Board } from './board';
import { openEars, THINKING_TIME_MS, type Ears } from './ears';
import { louder, ReplyReader, startsWithVideo, toWav } from './reply';
import { canUseHeart, loadHeart, Speaker, type VoiceKind } from './speaker';

/**
 * One live call with the voice tutor. The student can talk over the tutor at any
 * time: the tutor goes quiet at once, and only gives up its turn when the server says
 * real words were spoken. A cough, an echo or an "mm-hm" and it simply carries on.
 */

export type Phase = 'idle' | 'loading' | 'listening' | 'hearing' | 'thinking' | 'speaking' | 'watching' | 'ended';

export interface CallLine { id: number; who: 'student' | 'tutor'; text: string }
export interface CallVideo {
  videoId: string; title: string; channel: string; query: string;
  /** What its YouTube page says it covers. */
  about: string;
  /** Stopped so the student can ask something. */
  paused: boolean;
}

export interface CallState {
  phase: Phase;
  /** 0 to 1 while the voice downloads the first time. */
  loaded: number;
  voice: VoiceKind;
  mic: 'on' | 'muted' | 'blocked';
  lines: CallLine[];
  board: Board;
  /** Boards from earlier in the call, oldest first. */
  pages: Board[];
  video: CallVideo | null;
  problem: { code: string; message: string } | null;
  /** The microphone keeps picking up the tutor's own voice. */
  echo: false | 'some' | 'constant';
  /** They stopped talking a moment ago, and it is about to count as finished. */
  pausing: boolean;
  /** Nothing heard for a while: the wrong microphone may be in use. */
  unheard: boolean;
  mics: { id: string; name: string }[];
  micId: string;
}

export const START: CallState = {
  phase: 'idle', loaded: 0, voice: 'heart', mic: 'on', lines: [], board: EMPTY_BOARD, video: null, problem: null, echo: false,
  pages: [], pausing: false, unheard: false, mics: [], micId: '',
};

interface HistoryTurn { role: 'student' | 'tutor'; text: string; cutOff?: boolean }

interface Turn {
  abort: AbortController;
  samples: Float32Array | null;
  heard: boolean;
  /** The reply has fully arrived. */
  finished: boolean;
  /** Everything the tutor meant to say. */
  text: string;
  lineId: number | null;
  /** What the student said. */
  asked?: string;
  /** Something from this turn is on the board. */
  drew?: boolean;
  /** This turn put up a ready-made picture. */
  pictured?: boolean;
  video: string | null;
  /** The student's line in the conversation, in case they carry on and it has to be redone. */
  askedLine?: number;
  /** The student spoke over the tutor. */
  cutIn: boolean;
  /** The turn on hold until we know this one is real speech. */
  previous: Turn | null;
}

const TUTOR_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/voice-tutor`;
/** Longest wait for a downloaded voice to get going. The call moves to it once it is ready. */
const WARM_UP_MS = 8000;
const NUDGE_AFTER_MS = 40_000;
/** This many false interruptions and the microphone must be hearing the speakers. */
const ECHOES = 1;
const TOO_MANY_ECHOES = 2;
const UNHEARD_AFTER_MS = 12_000;
const MIC_KEY = 'tasktrack.tutor.mic';
const HANG_UP_AFTER_MS = 150_000;
const MAX_SAMPLES = 16000 * 58;
/** Errors that end the call: trying again would not help. */
const FINAL_ERRORS = new Set(['premium', 'signin', 'credits']);

export class TutorCall {
  state: CallState = START;
  private history: HistoryTurn[] = [];
  private turn: Turn | null = null;
  private speaker: Speaker | null = null;
  private ears: Ears | null = null;
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private cutIn = false;
  /** They stopped mid-sentence: what they said so far, and the timer that answers it anyway. */
  private hold: { timer: number; go: () => void } | null = null;
  /** The turn the tutor was still thinking about when the student carried on talking. */
  private resumed: Turn | null = null;
  /** They pressed "I'm done", so don't wait for the rest of a sentence. */
  private answerNow = false;
  /** The latest video of the call, so the tutor can teach from it. */
  private lesson: { video: CallVideo; at: number; watched: boolean } | null = null;
  private lastSaid = { text: '', at: 0 };
  /** When the sound now being heard began. */
  private soundAt = 0;
  private quiet: number | null = null;
  private unheardTimer: number | null = null;
  /** The student's own notes on the board, and whether they drew by hand. */
  private theirBoard = { text: '', drew: false };
  /** The microphone's loudness, for the meter. Kept out of the state: it changes many times a second. */
  onLevel: (level: number) => void = () => {};
  private nudged = false;
  private lineId = 1;
  private useDeviceVoice: (() => void) | null = null;
  private falseCutIns = 0;
  private heartArrived = false;
  private wakeLock: { release(): Promise<void> } | null = null;

  constructor(private topic: string, private onChange: (s: CallState) => void) {}

  private set(change: Partial<CallState>) {
    this.state = { ...this.state, ...change };
    this.onChange(this.state);
  }
  private get over() { return this.state.phase === 'ended'; }

  /** Must be called from a click, or browsers won't allow sound. */
  async start() {
    this.set({ phase: 'loading' });
    const opener = startsWithVideo(this.topic);
    if (opener) void findVideo(this.topic, true); // ready by the time the tutor has said hello
    const ctx = new AudioContext();
    this.ctx = ctx;
    void ctx.resume();
    // A phone call or a locked screen can stop the sound; start it again afterwards.
    ctx.onstatechange = () => { if (!this.over && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {}); };
    const nav = navigator as { audioSession?: { type: string }; wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (nav.audioSession) nav.audioSession.type = 'play-and-record';
    void nav.wakeLock?.request('screen').then((l) => { if (this.over) void l.release(); else this.wakeLock = l; }).catch(() => {});
    // Wake the server now, so the first answer isn't the slow one.
    void fetch(TUTOR_URL, { method: 'OPTIONS' }).catch(() => {});
    let saved = '';
    try { saved = window.localStorage.getItem(MIC_KEY) ?? ''; } catch { /* storage is off */ }
    const micAsked = openMic(saved);
    const speaker = new Speaker(ctx);
    this.speaker = speaker;

    const voice = (async () => {
      if (!(await canUseHeart())) return;
      const skip = new Promise<'skip'>((r) => { this.useDeviceVoice = () => r('skip'); });
      let warming: number | null = null;
      const loading = loadHeart((v) => {
        if (this.state.phase !== 'loading') return;
        this.set({ loaded: v });
        // Downloaded, but a busy computer can take long to get it going: start without it.
        if (v >= 0.98) warming ??= window.setTimeout(() => this.skipVoice(), WARM_UP_MS);
      });
      // If they start without it, move to the good voice as soon as it is here.
      void loading.then(() => { this.heartArrived = true; if (this.state.phase === 'listening') this.betterVoice(); }, () => {});
      const got = await Promise.race([loading, skip]).catch(() => 'skip' as const);
      if (warming !== null) window.clearTimeout(warming);
      if (got !== 'skip') speaker.useHeart();
    })();

    this.stream = await micAsked;
    if (this.over) { this.stream?.getTracks().forEach((t) => t.stop()); return; }
    await this.hearWith(this.stream);
    await voice;
    if (this.over) { this.ears?.close(); return; }
    this.set({ voice: speaker.kind, loaded: 1, mic: this.ears ? 'on' : 'blocked' });

    speaker.onStart = () => {
      this.clearQuiet();
      this.ears?.tutorTalking(true);
      if (this.state.phase !== 'hearing') this.set({ phase: 'speaking' });
    };
    speaker.onIdle = () => this.tutorFinished();
    speaker.onTooSlow = () => { this.heartArrived = false; this.set({ voice: 'device' }); };
    await this.ears?.listen(true);
    if (opener) {
      this.sayLocal(`Hey! Let's do ${this.topic}. We'll start with a short video, then I'll go through it with you. Pause it whenever you want to ask me something.`, this.topic);
    } else {
      this.sayLocal(this.topic ? `Hey! So, ${this.topic}. Tell me exactly where you're stuck.` : 'Hey! What do you want to learn today?');
    }
  }

  private async hearWith(stream: MediaStream | null) {
    const ctx = this.ctx;
    if (!stream || !ctx) return;
    stream.getAudioTracks()[0]?.addEventListener('ended', () => { if (!this.over && this.stream === stream) this.set({ mic: 'blocked' }); });
    try {
      this.ears = await openEars(stream, ctx, {
        onSound: () => {
          this.soundAt = performance.now();
          if (this.state.phase !== 'speaking') return;
          this.speaker?.duck(true);
          // It was a cough or a chair: don't stay quiet until the pause is over.
          window.setTimeout(() => { if (this.state.phase === 'speaking') this.speaker?.duck(false); }, 900);
        },
        onFalseAlarm: () => this.speaker?.duck(false),
        onSpeech: () => this.studentStarted(),
        onFinished: (samples) => this.studentFinished(samples),
        onPausing: (on) => this.set({ pausing: on && this.state.phase === 'hearing' }),
        onLevel: (level) => this.onLevel(level),
      });
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      this.ears = null;
      this.stream = null;
      return;
    }
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
    const mics = all.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label).map((d) => ({ id: d.deviceId, name: d.label }));
    this.set({ mics, micId: stream.getAudioTracks()[0]?.getSettings().deviceId ?? '' });
  }

  /** Change microphone in the middle of a call. */
  async useMic(id: string) {
    const stream = await openMic(id);
    if (!stream) return;
    if (this.over) { stream.getTracks().forEach((t) => t.stop()); return; }
    try { window.localStorage.setItem(MIC_KEY, id); } catch { /* storage is off */ }
    this.ears?.close();
    this.stream = stream;
    await this.hearWith(stream);
    if (this.state.phase === 'hearing') this.set({ phase: this.restPhase() });
    this.set({ mic: this.ears ? 'on' : 'blocked', unheard: false });
    this.ears?.tutorTalking(this.state.phase === 'speaking');
    if (this.state.phase !== 'watching') await this.ears?.listen(true);
    if (this.state.phase === 'listening') this.rest();
  }

  /** The student says they are done, so answer without waiting for the pause. */
  finishNow() {
    if (this.hold) { this.hold.go(); return; }
    if (this.state.phase !== 'hearing') return;
    this.answerNow = true;
    void this.ears?.finish();
  }

  /** What the student added to the board themselves. */
  studentBoard(text: string, drew: boolean) { this.theirBoard = { text: text.slice(0, 600), drew }; }

  /** A clean board; the old one is kept as an earlier page. */
  newPage() {
    const { board, pages } = this.state;
    if (board.source.length || this.theirBoard.text || this.theirBoard.drew) this.set({ pages: [...pages, board], board: draw(board, 'clear', '') });
  }

  /** Don't wait for the download: use the voice built into this device. */
  skipVoice() { this.useDeviceVoice?.(); }

  setMuted(muted: boolean) {
    if (!this.ears) return;
    this.hold?.go();
    this.set({ mic: muted ? 'muted' : 'on' });
    if (this.state.phase === 'hearing') { this.speaker?.resume(); this.set({ phase: this.restPhase() }); }
    if (this.state.phase !== 'watching') void this.ears.listen(!muted);
  }

  /** Stop the tutor talking without saying anything. */
  hush() {
    if (this.state.phase !== 'speaking') return;
    this.giveUpTurn();
    this.rest();
  }

  type(text: string) {
    const t = text.trim();
    if (!t || this.over || this.state.phase === 'loading' || this.state.phase === 'idle') return;
    if (this.state.phase === 'watching') this.pauseVideo();
    this.speaker?.pause();
    void this.send({ text: t });
  }

  /** The video was closed. `watched` asks the tutor to check they understood it. */
  closeVideo(watched: boolean) {
    const video = this.state.video;
    if (!video || this.over) return;
    if (this.state.phase !== 'watching') this.giveUpTurn();
    if (this.lesson) this.lesson.watched ||= watched;
    this.leaveVideo();
    if (watched) void this.send({ text: `I just finished watching the video about ${video.query}. Teach me the main idea, then check I got it.` });
    else this.rest();
  }

  /** Stop the video to ask something, like putting a hand up in class. */
  pauseVideo() {
    const { video, phase } = this.state;
    if (!video || phase !== 'watching') return;
    this.set({ video: { ...video, paused: true } });
    if (this.state.mic === 'on') void this.ears?.listen(true);
    this.rest();
  }

  keepWatching() {
    const { video } = this.state;
    if (!video?.paused || this.over) return;
    this.giveUpTurn();
    this.clearQuiet();
    this.ears?.tutorTalking(false);
    void this.ears?.listen(false);
    this.set({ video: { ...video, paused: false }, phase: 'watching', pausing: false });
  }

  /** How far the video has played, in seconds. */
  videoAt(seconds: number) { if (this.lesson) this.lesson.at = seconds; }

  end() {
    if (this.over) return;
    this.clearQuiet();
    this.dropHold();
    this.turn?.previous?.abort.abort();
    this.turn?.abort.abort();
    this.turn = null;
    this.speaker?.close();
    this.ears?.close();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.wakeLock?.release().catch(() => {});
    void this.ctx?.close().catch(() => {});
    this.set({ phase: 'ended', video: null });
  }

  // ---- the student ----

  private studentStarted() {
    if (this.over || this.state.phase === 'watching') return;
    this.clearQuiet();
    this.nudged = false;
    this.dropHold();
    this.resumed = this.state.phase === 'thinking' ? this.turn : null;
    this.cutIn = this.state.phase === 'speaking';
    this.speaker?.pause();
    this.set({ phase: 'hearing', problem: null, unheard: false });
  }

  private studentFinished(samples: Float32Array) {
    if (this.over || this.state.phase !== 'hearing') return;
    // They paused mid-thought and carried on before the tutor had said anything: it is all one question.
    const before = this.turn;
    if (before?.samples && (!before.heard || before === this.resumed)) {
      before.abort.abort();
      const joined = new Float32Array(before.samples.length + samples.length);
      joined.set(before.samples);
      joined.set(samples, before.samples.length);
      samples = joined;
      if (before.heard) {
        if (this.history[this.history.length - 1]?.role === 'student') this.history.pop();
        this.set({ lines: this.state.lines.filter((l) => l.id !== before.askedLine && l.id !== before.lineId) });
        this.speaker?.clear();
      }
      this.turn = before.heard ? null : before.previous;
      this.cutIn ||= before.cutIn;
    }
    void this.send({ samples: samples.length > MAX_SAMPLES ? samples.slice(-MAX_SAMPLES) : samples });
  }

  /** They stopped in the middle of a sentence. Wait a little, then answer what there is. */
  private waitForMore(turn: Turn, heard: string) {
    this.dropHold();
    const go = () => {
      this.dropHold();
      if (this.over || this.turn !== turn) return;
      this.turn = turn.previous;
      this.cutIn = turn.cutIn;
      void this.send({ text: heard, kept: turn.samples ?? undefined });
    };
    this.hold = { timer: window.setTimeout(go, THINKING_TIME_MS), go };
    this.set({ phase: 'hearing', pausing: false });
  }
  private dropHold() {
    if (this.hold) window.clearTimeout(this.hold.timer);
    this.hold = null;
  }

  // ---- the tutor ----

  /** `kept` is the recording behind `text`, in case they carry on talking. */
  private async send(input: { samples?: Float32Array; text?: string; kept?: Float32Array }) {
    const speaker = this.speaker;
    if (!speaker) return;
    this.clearQuiet();
    this.dropHold();
    const early = !this.answerNow;
    this.answerNow = false;
    this.resumed = null;
    const previous = this.turn;
    const cutIn = this.cutIn;
    this.cutIn = false;
    const turn: Turn = {
      abort: new AbortController(), samples: input.samples ?? input.kept ?? null, heard: false, finished: false, text: '', lineId: null, video: null,
      cutIn, previous,
    };
    this.turn = turn;
    this.set({ phase: 'thinking', problem: null, pausing: false });

    const justSaid = this.soundAt - this.lastSaid.at < 1500 ? this.lastSaid.text : '';
    const heardSoFar = speaker.heard();
    const form = new FormData();
    form.append('payload', JSON.stringify({
      topic: this.topic,
      board: this.state.board.source.join('\n').slice(-2000),
      studentBoard: this.theirBoard.text,
      studentDrew: this.theirBoard.drew,
      text: input.text,
      early: early && !!input.samples,
      video: this.lesson ? { ...this.lesson.video, at: Math.round(this.lesson.at), watched: this.lesson.watched, open: !!this.state.video } : null,
      tutorWasSaying: input.samples ? (cutIn ? speaker.saying : justSaid) : '',
      // "Yeah" while the tutor talks means go on. After a question it is an answer.
      tutorTalking: cutIn && !/\?["'”)]*$/.test(speaker.saying),
      history: heardSoFar ? [...this.history, { role: 'tutor', text: heardSoFar, cutOff: true }] : this.history,
    }));
    if (input.samples) form.append('audio', toWav(louder(input.samples)), 'speech.wav');

    const reader = new ReplyReader();
    let ignored = false;
    try {
      for await (const event of openTurn(form, turn.abort.signal)) {
        // A turn on hold keeps reading, so it can carry on if this was only a cough.
        if (turn.abort.signal.aborted) return;
        if (event.ignored) { ignored = true; break; }
        if (event.waiting) { if (this.turn === turn) this.waitForMore(turn, event.waiting); return; }
        if (event.error) throw new TurnError(event.error.code, event.error.message);
        if (event.heard) {
          turn.heard = true;
          turn.asked = event.heard;
          turn.askedLine = this.takeTurn(previous, event.heard);
        }
        if (event.t) {
          turn.text += event.t;
          this.perform(turn, reader.push(event.t));
        }
        if (event.done) announceCreditsChanged();
      }
    } catch (e) {
      if (turn.abort.signal.aborted) return;
      if (this.turn !== turn) { turn.finished = true; return; }
      this.trouble(turn, previous, e);
      return;
    }
    if (turn.abort.signal.aborted) return;
    if (ignored) { this.carryOn(previous, cutIn); return; }
    this.perform(turn, reader.end());
    turn.finished = true;
    turn.previous = null;
    if (this.turn === turn && !speaker.busy) this.tutorFinished();
  }

  /** The student really said something: the old turn is over. */
  private takeTurn(previous: Turn | null, heard: string): number {
    previous?.abort.abort();
    this.commitTutor(previous, true);
    this.speaker?.clear();
    this.history.push({ role: 'student', text: heard });
    return this.addLine('student', heard);
  }

  /** It was only a noise: go back to whatever was happening. */
  private carryOn(previous: Turn | null, wasCutIn: boolean) {
    if (wasCutIn) this.falseCutIns++;
    if (wasCutIn && this.falseCutIns === ECHOES) {
      this.ears?.hearsItself();
      this.set({ echo: 'some' });
    } else if (wasCutIn && this.falseCutIns === TOO_MANY_ECHOES) {
      this.ears?.takeTurns();
      this.set({ echo: 'constant' });
    }
    this.turn = previous && !previous.abort.signal.aborted ? previous : null;
    const waiting = !!this.turn && !this.turn.finished && !this.speaker?.busy;
    this.set({ phase: waiting ? 'thinking' : 'listening' });
    this.speaker?.resume();
  }

  private perform(turn: Turn, parts: ReturnType<ReplyReader['push']>) {
    for (const part of parts) {
      if (part.type === 'say') {
        if (turn.lineId === null) turn.lineId = this.addLine('tutor', part.text);
        else this.growLine(turn.lineId, part.text);
        this.speaker?.say(part.text);
      } else if (part.type === 'draw') {
        // Wait for the words before it, so the drawing appears as it is explained.
        this.speaker?.then(() => {
          const { board } = this.state;
          const pointing = part.command === 'highlight';
          if (part.command === 'clear' || (!pointing && !turn.drew && needsNewPage(board, part.command, part.args, turn.asked ?? ''))) this.newPage();
          if (part.command === 'clear') turn.pictured = false;
          else {
            const on = besidePicture(this.state.board, part.command, turn.asked ?? '', !!turn.pictured);
            if (on) this.set({ board: draw(on, part.command, part.args) });
            if (part.command === 'picture') turn.pictured = this.state.board.ready;
          }
          if (!pointing) turn.drew = true;
        });
      } else if (!turn.video) {
        turn.video = part.query;
        void findVideo(part.query, true); // look while the tutor is still talking
      }
    }
  }

  /** The speaker ran out of sentences: the turn is over once the reply has all arrived. */
  private tutorFinished() {
    const turn = this.turn;
    if (this.over || (turn && !turn.finished)) return;
    if (this.state.phase === 'hearing') return;
    this.ears?.tutorTalking(false);
    this.lastSaid = { text: this.speaker?.saying ?? '', at: performance.now() };
    this.commitTutor(turn, false);
    this.speaker?.clear();
    this.turn = null;
    if (turn?.video) void this.openVideo(turn.video);
    else this.rest();
  }

  private commitTutor(turn: Turn | null, cut: boolean) {
    const text = this.speaker?.heard() ?? '';
    if (!text) return;
    this.history.push(cut && this.speaker?.busy ? { role: 'tutor', text, cutOff: true } : { role: 'tutor', text });
    if (cut && turn?.lineId && this.speaker?.busy) {
      this.set({ lines: this.state.lines.map((l) => (l.id === turn.lineId ? { ...l, text: `${text}…` } : l)) });
    }
  }

  private giveUpTurn() {
    this.turn?.previous?.abort.abort();
    this.turn?.abort.abort();
    this.commitTutor(this.turn, true);
    this.speaker?.clear();
    this.turn = null;
  }

  private async openVideo(query: string) {
    this.set({ phase: 'thinking' });
    const found = await findVideo(query, true);
    if (this.over || this.state.phase !== 'thinking' || this.turn) return;
    if (!found.ok) {
      this.sayLocal('I couldn’t find a good video for that one, so let’s work through it together. Which part feels hardest?');
      return;
    }
    // Stop listening, or the video itself would interrupt the call.
    await this.ears?.listen(false);
    const video = { videoId: found.videoId, title: found.title, channel: found.channel, about: found.about ?? '', query, paused: false };
    this.lesson = { video, at: 0, watched: false };
    this.set({ phase: 'watching', video });
  }

  private leaveVideo() {
    this.set({ video: null, phase: 'listening' });
    if (this.state.mic === 'on') void this.ears?.listen(true);
  }

  private trouble(turn: Turn, previous: Turn | null, e: unknown) {
    const problem = e instanceof TurnError
      ? { code: e.code, message: e.message }
      : { code: 'network', message: 'I lost you for a second. Check your internet, then say that again.' };
    if (!turn.heard) previous?.abort.abort();
    if (turn.heard && !turn.text) this.history.pop();
    this.commitTutor(turn.heard ? turn : previous, true);
    this.speaker?.clear();
    this.turn = null;
    this.set({ problem });
    if (FINAL_ERRORS.has(problem.code)) this.end();
    else this.sayLocal(problem.message);
  }

  /** Something the app says itself: instant, and costs no credits. */
  private sayLocal(text: string, video: string | null = null) {
    this.turn = {
      abort: new AbortController(), samples: null, heard: true, finished: true, text, lineId: this.addLine('tutor', text), video,
      cutIn: false, previous: null,
    };
    // A sentence at a time, so the first one is ready quickly.
    for (const s of text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]) this.speaker?.say(s.trim());
  }

  // ---- small things ----

  private addLine(who: CallLine['who'], text: string): number {
    const id = this.lineId++;
    this.set({ lines: [...this.state.lines, { id, who, text }].slice(-200) });
    return id;
  }
  private growLine(id: number, more: string) {
    this.set({ lines: this.state.lines.map((l) => (l.id === id ? { ...l, text: `${l.text} ${more}` } : l)) });
  }
  private restPhase(): Phase { return this.turn && !this.turn.finished ? 'thinking' : this.speaker?.busy ? 'speaking' : 'listening'; }

  private betterVoice() {
    if (!this.heartArrived || this.over || !this.speaker || this.speaker.busy) return;
    this.speaker.useHeart();
    if (this.state.voice !== this.speaker.kind) this.set({ voice: this.speaker.kind });
  }

  private rest() {
    if (this.over) return;
    this.betterVoice();
    this.ears?.tutorTalking(false);
    this.set({ phase: 'listening' });
    this.clearQuiet();
    if (this.state.mic === 'on') this.unheardTimer = window.setTimeout(() => { if (this.state.phase === 'listening') this.set({ unheard: true }); }, UNHEARD_AFTER_MS);
    this.quiet = window.setTimeout(() => {
      if (this.state.phase !== 'listening') return;
      if (!this.nudged && this.state.mic === 'on') {
        this.nudged = true;
        this.sayLocal('Take your time. I’m still here if you want a hint.');
      } else {
        this.set({ problem: { code: 'quiet', message: 'The call ended because it went quiet. Start again whenever you like.' } });
        this.end();
      }
    }, this.nudged || this.state.mic !== 'on' ? HANG_UP_AFTER_MS : NUDGE_AFTER_MS);
  }
  private clearQuiet() {
    if (this.quiet !== null) window.clearTimeout(this.quiet);
    this.quiet = null;
    if (this.unheardTimer !== null) window.clearTimeout(this.unheardTimer);
    this.unheardTimer = null;
  }
}

/** The microphone they picked last time, or the usual one if it is gone. */
async function openMic(id: string): Promise<MediaStream | null> {
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
  if (!navigator.mediaDevices) return null;
  if (id) {
    const picked = await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: id } } }).catch(() => null);
    if (picked) return picked;
  }
  return navigator.mediaDevices.getUserMedia({ audio }).catch(() => null);
}

class TurnError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

interface TurnEvent {
  heard?: string; t?: string; ignored?: string; waiting?: string; done?: boolean; error?: { code: string; message: string };
}

async function* openTurn(form: FormData, signal: AbortSignal): AsyncGenerator<TurnEvent> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new TurnError('signin', 'Please sign in again and retry.');
  const res = await fetch(TUTOR_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '' },
    body: form,
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as TurnEvent | null;
    throw new TurnError(body?.error?.code ?? 'unavailable', body?.error?.message ?? 'The voice tutor is unavailable right now. Please try again later.');
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf('\n\n')) >= 0) {
      const event = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 2);
      if (event.startsWith('data:')) yield JSON.parse(event.slice(5)) as TurnEvent;
    }
  }
}
