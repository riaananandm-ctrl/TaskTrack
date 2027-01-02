import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  cleanHeard, cleanHistory, cleanVideo, hearingHint, instantOpening, isEcho, isListeningNoise, isUnfinished, lessonDue, lessonSearch, mustSketch,
  systemPrompt, toMessages, turnNote, withNote, type HeardSegment,
} from './rules.ts';

/**
 * Voice tutor (Premium and Max only): one turn of a live call.
 *
 * The browser sends a multipart form with `payload` (JSON) and, when the student
 * spoke, `audio` (a short WAV). The answer is a stream of server-sent events:
 *   {heard}            what the student said
 *   {ignored: reason}  nothing to answer (noise, echo, "mm-hm"); the tutor carries on
 *   {waiting}          they stopped mid-sentence: what was said so far, not answered yet
 *   {t}                the next words of the tutor's reply
 *   {done, usage}      finished
 *   {error: {code, message}}
 *
 * Recordings go to Groq to be turned into text and are never stored or logged here.
 * Credits: 1 per answered turn (long turns cost more by tokens). Turns that are
 * ignored cost nothing and failed ones are refunded.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
  'Access-Control-Max-Age': '7200',
};

const COST = 1;
const MAX_AUDIO_BYTES = 2_000_000; // about 60 seconds of 16 kHz mono WAV
// Groq may count this against the per-minute limit up front, so keep it near what a turn needs.
const MAX_REPLY_TOKENS = 1000;
// Laying out a drawing, or planning an explanation, takes more thinking.
const MAX_THINKING_TOKENS = 2000;
const HEAR_TIMEOUT_MS = 15_000;
const REPLY_TIMEOUT_MS = 30_000;

const GROQ = 'https://api.groq.com/openai/v1';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/openai';
// The full model hears accents and subject words better; the turbo one is the backup.
const HEARING_MODELS = ['whisper-large-v3', 'whisper-large-v3-turbo'];
const TUTOR_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
// Text only, when Groq is out of quota. Voice recordings are never sent to Google.
const BACKUP_MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];

/** Who a sign-in belongs to, remembered for a few minutes so each answer doesn't wait for it to be checked again. */
const KNOWN_FOR_MS = 5 * 60_000;
const known = new Map<string, { userId: string; until: number }>();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
const fail = (code: string, message: string, status: number) => json({ error: { code, message } }, status);

async function serviceRpc(userId: string, fn: string, args: Record<string, unknown>) {
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await admin.rpc(fn, { p_user: userId, ...args });
    if (error) console.error(`${fn} failed:`, error.message);
    return data;
  } catch (e) {
    console.error(`${fn} failed:`, e instanceof Error ? e.message : 'unknown');
    return null;
  }
}

/** Speech to text. Returns null when every hearing model failed. */
async function hear(key: string, audio: File, hint: string): Promise<string | null> {
  for (const model of HEARING_MODELS) {
    const form = new FormData();
    form.append('file', audio, 'speech.wav');
    form.append('model', model);
    form.append('language', 'en');
    form.append('temperature', '0');
    form.append('response_format', 'verbose_json');
    if (hint) form.append('prompt', hint);
    try {
      const res = await fetch(`${GROQ}/audio/transcriptions`, {
        method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(HEAR_TIMEOUT_MS),
      });
      if (!res.ok) {
        console.error(`Hearing failed (${model}):`, res.status, (await res.text()).slice(0, 200));
        continue;
      }
      const data = (await res.json()) as { text?: string; segments?: HeardSegment[] };
      return cleanHeard(data.text ?? '', data.segments ?? []);
    } catch (e) {
      console.error(`Hearing threw (${model}):`, e instanceof Error ? e.message : 'unknown');
    }
  }
  return null;
}

function speedOptions(model: string, thinking: boolean): Record<string, unknown> {
  if (model.startsWith('openai/gpt-oss')) return { reasoning_effort: thinking ? 'medium' : 'low', include_reasoning: false };
  if (model.startsWith('qwen/')) return { reasoning_effort: 'none' };
  return { reasoning_effort: 'low' };
}

async function openReply(base: string, key: string, model: string, messages: unknown[], thinking: boolean): Promise<ReadableStream<Uint8Array> | null> {
  const send = (extra: Record<string, unknown>) => fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, messages, temperature: 0.7, stream: true, stream_options: { include_usage: true },
      max_completion_tokens: thinking ? MAX_THINKING_TOKENS : MAX_REPLY_TOKENS, ...extra,
    }),
    signal: AbortSignal.timeout(REPLY_TIMEOUT_MS),
  });
  try {
    let res = await send(speedOptions(model, thinking));
    if (res.status === 400 || res.status === 422) {
      await res.body?.cancel();
      res = await send({});
    }
    if (res.ok && res.body) return res.body;
    console.error(`Tutor reply failed (${model}):`, res.status, (await res.text()).slice(0, 200));
  } catch (e) {
    console.error(`Tutor reply threw (${model}):`, e instanceof Error ? e.message : 'unknown');
  }
  return null;
}

/** Pass each piece of text on as it arrives; resolves with the tokens used. */
async function readReply(body: ReadableStream<Uint8Array>, onText: (t: string) => void): Promise<number> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let tokens = 0;
  while (true) {
    const { value, done } = await reader.read();
    buffer += done ? '\n' : value;
    let cut: number;
    while ((cut = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 1);
      if (!line.startsWith('data:') || line === 'data: [DONE]') continue;
      try {
        const d = JSON.parse(line.slice(5));
        const text = d.choices?.[0]?.delta?.content;
        if (typeof text === 'string' && text) onText(text);
        tokens = Number(d.usage?.total_tokens ?? d.x_groq?.usage?.total_tokens) || tokens;
      } catch { /* keep-alive or partial line */ }
    }
    if (done) return tokens;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });
  if (req.method !== 'POST') return fail('method', 'Method not allowed.', 405);

  const groqKey = Deno.env.get('GROQ_API_KEY');
  const geminiKey = Deno.env.get('GEMINI_API_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!groqKey || !supabaseUrl || !anonKey) return fail('unavailable', 'The voice tutor is unavailable right now.', 503);

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return fail('signin', 'Please sign in again and retry.', 401);
  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Who is calling, and their plan, come from the database, never from the request.
  const remembered = known.get(authHeader);
  let userId = remembered && remembered.until > Date.now() ? remembered.userId : '';
  if (!userId) {
    const [{ data: userData, error: userError }, { data: access }] = await Promise.all([
      supabase.auth.getUser(), supabase.rpc('get_tool_access'),
    ]);
    if (userError || !userData?.user?.id) return fail('signin', 'Please sign in again and retry.', 401);
    const plan = (access as Record<string, unknown> | null)?.plan;
    if (plan !== 'pro' && plan !== 'max') return fail('premium', 'The voice tutor is part of Premium and Max.', 403);
    userId = userData.user.id;
    if (known.size > 500) known.clear();
    known.set(authHeader, { userId, until: Date.now() + KNOWN_FOR_MS });
  }

  if (Number(req.headers.get('Content-Length') ?? 0) > MAX_AUDIO_BYTES + 100_000) {
    return fail('too_long', 'That was a bit long for me. Try a shorter question.', 413);
  }
  let payload: Record<string, unknown>;
  let audio: File | null = null;
  try {
    const form = await req.formData();
    payload = JSON.parse(String(form.get('payload') ?? '{}'));
    const file = form.get('audio');
    if (file instanceof File) audio = file;
  } catch {
    return fail('bad_request', 'I could not read that. Please try again.', 400);
  }
  if (audio && (audio.size > MAX_AUDIO_BYTES || audio.size < 1000)) {
    return fail('too_long', 'I could not use that recording. Please try again.', 400);
  }
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const topic = str(payload.topic, 120);
  // What the tutor drew earlier, without anything that could look like a new rule.
  const board = str(payload.board, 2000).split('\n').filter((l) => /^(title|write|show|step|why|answer|note|flow|cycle|mindmap|table|graph|picture|line|arrow|rect|circle|ellipse|text|path): /.test(l)).join('\n');
  const studentBoard = str(payload.studentBoard, 600);
  const typed = str(payload.text, 1500);
  const tutorWasSaying = str(payload.tutorWasSaying, 1500);
  const history = cleanHistory(payload.history);
  const video = cleanVideo(payload.video);
  if (!audio && !typed) return fail('bad_request', 'Say or type something first.', 400);

  let gone = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: unknown) => {
        if (gone) return;
        try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)); } catch { gone = true; }
      };
      let reserved = false;
      let said = false;
      try {
        let heard = typed;
        if (audio) {
          const result = await hear(groqKey, audio, hearingHint(topic, board));
          if (result === null) {
            send({ error: { code: 'hearing', message: 'I can’t hear well right now. You can type to me instead.' } });
            return;
          }
          heard = result;
          const reason = !heard ? 'silence'
            : tutorWasSaying && isEcho(heard, tutorWasSaying) ? 'echo'
            : payload.tutorTalking === true && isListeningNoise(heard) ? 'listening' : null;
          if (reason) { send({ ignored: reason }); return; }
          if (payload.early === true && isUnfinished(heard)) { send({ waiting: heard }); return; }
        }
        send({ heard });
        if (gone) return;

        const lesson = lessonDue(heard, video, !history.some((t) => t.role === 'student'));
        const opened = lesson ? '' : instantOpening(heard, video);
        // Worth a little more thought, and the student is already hearing the opening.
        const thinking = !!opened || mustSketch(heard);
        const messages = [
          { role: 'system', content: systemPrompt(topic, lesson ? '' : board, studentBoard, payload.studentDrew === true, heard, { video, lesson }) },
          ...toMessages(history), { role: 'user', content: withNote(heard, turnNote(heard, { video, lesson, opened })) },
        ];
        const attempts: [string, string, string][] = TUTOR_MODELS.map((m) => [GROQ, groqKey, m]);
        if (geminiKey) for (const m of BACKUP_MODELS) attempts.push([GEMINI, geminiKey, m]);
        // Start the answer while the credit is being taken; it is thrown away if there isn't one.
        const first = openReply(...attempts[0], messages, thinking);
        const dropFirst = () => void first.then((b) => b?.cancel()).catch(() => {});

        const { data, error } = await supabase.rpc('reserve_ai_credits', { p_cost: COST });
        if (error || !(Array.isArray(data) ? data[0] : data)?.allowed) dropFirst();
        if (error) {
          const fast = /rate_limited/.test(error.message);
          if (!fast) console.error('Credit reservation failed:', error.message);
          send({ error: fast
            ? { code: 'slow_down', message: 'We’re going really fast. Give me a few seconds, then say that again.' }
            : { code: 'unavailable', message: 'The voice tutor is unavailable right now.' } });
          return;
        }
        const credit = Array.isArray(data) ? data[0] : data;
        if (!credit?.allowed) {
          send({ error: { code: 'credits', message: 'You’ve used all your AI credits for this month. They refill on the 1st.' } });
          return;
        }
        reserved = true;

        if (opened) send({ t: `${opened}\n` });
        if (lesson && board) send({ t: '[[clear]]\n' });
        let tokens = 0;
        let reply = '';
        for (const [i, [base, key, model]] of attempts.entries()) {
          if (gone) { if (i === 0) dropFirst(); break; }
          const body = await (i === 0 ? first : openReply(base, key, model, messages, thinking));
          if (!body) continue;
          try {
            tokens += await readReply(body, (t) => { said = true; reply += t; send({ t }); });
          } catch (e) {
            console.error(`Tutor stream broke (${model}):`, e instanceof Error ? e.message : 'unknown');
          }
          // Once words have gone out, never start again with another model.
          if (said) break;
        }
        if (!said) {
          if (!gone) send({ error: { code: 'busy', message: 'I’m a bit busy right now. Try again in a minute. That didn’t use a credit.' } });
          return;
        }
        // The lesson depends on the video, so never leave it to the model to remember.
        if (lesson && !reply.includes('[[video:')) send({ t: `\n[[video: ${lessonSearch(heard)} explained]]` });
        const extraRaw = await serviceRpc(userId, 'charge_ai_tokens_for', { p_tokens: Math.round(tokens), p_base_cost: COST });
        const extra = typeof extraRaw === 'number' ? extraRaw : 0;
        send({ done: true, usage: { cost: COST + extra, remaining: Math.max(credit.remaining - extra, 0) } });
      } catch (e) {
        console.error('Voice tutor failed:', e instanceof Error ? e.message : 'unknown');
        send({ error: { code: 'unavailable', message: 'Something went wrong. Please try again.' } });
      } finally {
        if (reserved && !said) await serviceRpc(userId, 'refund_ai_credits_for', { p_cost: COST });
        try { controller.close(); } catch { /* the student already hung up */ }
      }
    },
    cancel() { gone = true; },
  });
  return new Response(stream, { headers: { ...corsHeaders, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
});
