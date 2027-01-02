import { createClient } from 'npm:@supabase/supabase-js@2';

/**
 * Finds ONE educational YouTube video for a search, so it can play inside TaskTrack.
 *
 * Only videos that are embeddable, pass YouTube's strict safe search, and sit in the
 * Education (27) or Science & Technology (28) categories are returned (Free and Premium).
 * Max students can play any video (any category, any length); safe search and the
 * age-restriction check still apply. Results are cached in video_lookup_cache. Needs the YOUTUBE_API_KEY secret; without it the app
 * falls back to opening a YouTube search in a new tab.
 *
 * With { mode: 'lesson' } (the voice tutor) it picks a short teaching video on every plan, and
 * returns what its page says it covers so the tutor can teach from it.
 *
 * With { mode: 'shorts' } (Max only) it returns a page of YouTube Shorts
 * for the scrollable Shorts feed, plus a token for the next page. Pages are cached in
 * shorts_lookup_cache.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

const EDUCATIONAL_CATEGORIES = new Set(['27', '28']);
const CACHE_DAYS = 30;
const DAILY_LOOKUPS_PER_USER = 40;
// Real lessons only: no Shorts (under 2 minutes) and nothing over an hour.
const MIN_SECONDS = 120;
const MAX_SECONDS = 3600;
// In a live lesson nobody wants to sit through half an hour.
const LESSON_SECONDS = 900;
// Shorts feed: YouTube Shorts are up to 3 minutes.
const SHORTS_MAX_SECONDS = 180;
const SHORTS_PER_PAGE = 15;

/** ISO 8601 duration ("PT12M30S") in seconds, or 0 if it can't be read. */
function durationSeconds(iso: unknown): number {
  const m = typeof iso === 'string' ? iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/) : null;
  if (!m) return 0;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
}

/** The useful part of a video's description: what it covers, without links and adverts. */
function covers(description: unknown): string {
  return String(description ?? '').split('\n')
    .map((l) => l.replace(/https?:\/\/\S+|www\.\S+|#\w+/g, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 8 && !/subscrib|patreon|follow (?:us|me)|instagram|twitter|facebook|tiktok|discord|merch|sponsor|donat|sign up|free trial|copyright|licen[cs]e|credits?:|music by|join /i.test(l))
    .join('\n').slice(0, 900);
}

/** What a remembered lesson video covers; null if it can no longer be played. */
async function lessonDetails(key: string, id: string): Promise<string | null> {
  const v = new URL('https://www.googleapis.com/youtube/v3/videos');
  v.search = new URLSearchParams({ part: 'snippet,status', id, key }).toString();
  const r = await fetch(v, { signal: AbortSignal.timeout(4000) }).catch(() => null);
  if (!r?.ok) return ''; // YouTube didn't answer: still play it, just without the details
  const it = (await r.json()).items?.[0];
  return it && it.status?.embeddable === true && it.status?.privacyStatus === 'public' ? covers(it.snippet?.description) : null;
}

/** Students are 13 to 18: no cartoons for small children, and nothing in another language. */
function rightForTeens(it: Record<string, any>): boolean {
  const s = it.snippet ?? {};
  const language = String(s.defaultAudioLanguage ?? s.defaultLanguage ?? 'en');
  return it.status?.madeForKids !== true && /^en/i.test(language)
    && !/\b(?:kids?|kidz|children|toddlers?|preschool|kindergarten|nursery|rhymes?|(?:grade|class|year) [1-5])\b|\bin (?:hindi|telugu|tamil|urdu)\b/i.test(`${s.title ?? ''} ${s.channelTitle ?? ''}`);
}

/** Without a level, a one-word search mostly finds videos for small children. */
const withLevel = (q: string) => (/\b(?:ib|myp|dp|gcse|igcse|a.?level|ap|high school|grade|class)\b/.test(q) ? q : `${q} ${/explain/.test(q) ? '' : 'explained '}high school`);

type Admin = ReturnType<typeof createClient>;

/** One lookup from the student's daily share of the YouTube quota; false when it's used up. */
async function takeLookup(admin: Admin, userId: string): Promise<boolean> {
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await admin
    .from('app_metrics')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('event_name', 'video_lookup')
    .gte('created_at', since);
  if ((count ?? 0) >= DAILY_LOOKUPS_PER_USER) return false;
  await admin.from('app_metrics').insert({ user_id: userId, event_name: 'video_lookup', event_data: {} });
  return true;
}

/** A page of safe, embeddable YouTube Shorts for the Shorts feed. */
async function shortsPage(admin: Admin, userId: string, query: string, pageToken: string): Promise<Response> {
  const cacheKey = `${query}|${pageToken}`;
  const { data: cached } = await admin
    .from('shorts_lookup_cache')
    .select('videos, next_page_token, fetched_at')
    .eq('cache_key', cacheKey)
    .maybeSingle();
  if (cached && Date.now() - new Date(cached.fetched_at as string).getTime() < CACHE_DAYS * 86_400_000) {
    return json({ ok: true, videos: cached.videos, nextPageToken: cached.next_page_token ?? null });
  }

  const key = Deno.env.get('YOUTUBE_API_KEY');
  if (!key) return json({ ok: false, error: 'not_configured' });
  if (!(await takeLookup(admin, userId))) return json({ ok: false, error: 'rate_limited' });

  try {
    const s = new URL('https://www.googleapis.com/youtube/v3/search');
    const params: Record<string, string> = {
      part: 'snippet', q: `${query} #shorts`, type: 'video', maxResults: String(SHORTS_PER_PAGE),
      videoDuration: 'short', videoEmbeddable: 'true', videoSyndicated: 'true', safeSearch: 'strict',
      relevanceLanguage: 'en', key,
    };
    if (pageToken) params.pageToken = pageToken;
    s.search = new URLSearchParams(params).toString();
    const sr = await fetch(s);
    if (!sr.ok) {
      console.error('YouTube shorts search failed', sr.status, (await sr.text()).slice(0, 200));
      return json({ ok: false, error: 'upstream' });
    }
    const sd = await sr.json();
    const nextPageToken: string | null = typeof sd.nextPageToken === 'string' ? sd.nextPageToken : null;
    const ids: string[] = (sd.items ?? []).map((i: { id?: { videoId?: string } }) => i.id?.videoId).filter(Boolean);
    const videos: { videoId: string; title: string; channel: string }[] = [];
    if (ids.length) {
      const v = new URL('https://www.googleapis.com/youtube/v3/videos');
      v.search = new URLSearchParams({ part: 'snippet,status,contentDetails', id: ids.join(','), key }).toString();
      const vr = await fetch(v);
      if (vr.ok) {
        const vd = await vr.json();
        const byId = new Map<string, Record<string, any>>((vd.items ?? []).map((i: Record<string, any>) => [i.id, i]));
        for (const id of ids) {
          const it = byId.get(id);
          if (!it) continue;
          const secs = durationSeconds(it.contentDetails?.duration);
          const ok = it.status?.embeddable === true
            && it.status?.privacyStatus === 'public'
            && it.contentDetails?.contentRating?.ytRating !== 'ytAgeRestricted'
            && it.snippet?.liveBroadcastContent === 'none'
            && secs > 0 && secs <= SHORTS_MAX_SECONDS;
          if (ok) videos.push({ videoId: id, title: String(it.snippet?.title ?? '').slice(0, 200), channel: String(it.snippet?.channelTitle ?? '').slice(0, 100) });
        }
      }
    }
    await admin.from('shorts_lookup_cache').upsert({
      cache_key: cacheKey, videos, next_page_token: nextPageToken, fetched_at: new Date().toISOString(),
    });
    return json({ ok: true, videos, nextPageToken });
  } catch (e) {
    console.error('shorts lookup failed', e instanceof Error ? e.message : 'unknown');
    return json({ ok: false, error: 'upstream' });
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return json({ ok: false, error: 'not_configured' }, 500);

  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  });
  const { data: userData } = await userClient.auth.getUser();
  if (!userData?.user) return json({ ok: false, error: 'auth' }, 401);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  // Max: no education-only filter, plus the Shorts feed. The plan comes from the database, never the request.
  const { data: access } = await userClient.rpc('get_tool_access');
  const plan = (access as Record<string, unknown> | null)?.plan;
  const maxPlan = plan === 'max';

  let search = '';
  let shorts = false;
  let lesson = false;
  let pageToken = '';
  try {
    const body = await req.json();
    search = typeof body?.search === 'string' ? body.search : '';
    shorts = body?.mode === 'shorts';
    lesson = body?.mode === 'lesson';
    pageToken = typeof body?.pageToken === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(body.pageToken) ? body.pageToken : '';
  } catch {
    return json({ ok: false, error: 'invalid_request' }, 400);
  }
  const query = search.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 200);
  if (query.length < 2) return json({ ok: false, error: 'invalid_request' }, 400);
  // A lesson is always a real teaching video, whatever the plan.
  const anyVideo = maxPlan && !lesson;
  // Separate cache entries, so an education-only "nothing suitable" never blocks a Max search.
  const cacheKey = anyVideo ? `any:${query}` : lesson ? `teen:${query}` : query;

  if (shorts) {
    if (!maxPlan) return json({ ok: false, error: 'premium' }, 403);
    return shortsPage(admin, userData.user.id, query, pageToken);
  }

  // Cached answer (including "nothing suitable") for 30 days.
  const { data: cached } = await admin
    .from('video_lookup_cache')
    .select('video_id, title, channel, fetched_at')
    .eq('query', cacheKey)
    .maybeSingle();
  const key = Deno.env.get('YOUTUBE_API_KEY');
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < CACHE_DAYS * 86_400_000) {
    if (!cached.video_id) return json({ ok: false, error: 'not_found' });
    const found = { ok: true, videoId: cached.video_id, title: cached.title, channel: cached.channel };
    if (!lesson || !key) return json(found);
    const about = await lessonDetails(key, cached.video_id);
    if (about !== null) return json({ ...found, about });
    // Taken down since: look for another one below.
  }
  if (!key) return json({ ok: false, error: 'not_configured' });

  // A fair share of the shared daily quota per student.
  if (!(await takeLookup(admin, userData.user.id))) return json({ ok: false, error: 'rate_limited' });

  try {
    const s = new URL('https://www.googleapis.com/youtube/v3/search');
    s.search = new URLSearchParams({
      part: 'snippet', q: lesson ? withLevel(query) : query, type: 'video', maxResults: lesson ? '20' : '12',
      videoEmbeddable: 'true', videoSyndicated: 'true', safeSearch: 'strict', relevanceLanguage: 'en', key,
    }).toString();
    const sr = await fetch(s);
    if (!sr.ok) {
      console.error('YouTube search failed', sr.status, (await sr.text()).slice(0, 200));
      return json({ ok: false, error: 'upstream' });
    }
    const sd = await sr.json();
    const ids: string[] = (sd.items ?? []).map((i: { id?: { videoId?: string } }) => i.id?.videoId).filter(Boolean);
    type Pick = { id: string; title: string; channel: string; about: string };
    let pick: Pick | null = null;
    let longer: Pick | null = null;
    if (ids.length) {
      const v = new URL('https://www.googleapis.com/youtube/v3/videos');
      v.search = new URLSearchParams({ part: 'snippet,status,contentDetails', id: ids.join(','), key }).toString();
      const vr = await fetch(v);
      if (vr.ok) {
        const vd = await vr.json();
        const byId = new Map<string, Record<string, any>>((vd.items ?? []).map((i: Record<string, any>) => [i.id, i]));
        for (const id of ids) {
          const it = byId.get(id);
          if (!it) continue;
          const ok = it.status?.embeddable === true
            && it.status?.privacyStatus === 'public'
            && (!lesson || rightForTeens(it))
            && (anyVideo || EDUCATIONAL_CATEGORIES.has(String(it.snippet?.categoryId)))
            && it.contentDetails?.contentRating?.ytRating !== 'ytAgeRestricted'
            && it.snippet?.liveBroadcastContent === 'none'
            && (anyVideo || (
              !/#shorts?\b/i.test(`${it.snippet?.title ?? ''} ${it.snippet?.description ?? ''}`)
              && durationSeconds(it.contentDetails?.duration) >= MIN_SECONDS
              && durationSeconds(it.contentDetails?.duration) <= MAX_SECONDS
            ));
          if (ok) {
            const found = {
              id, title: String(it.snippet?.title ?? '').slice(0, 200), channel: String(it.snippet?.channelTitle ?? '').slice(0, 100),
              about: covers(it.snippet?.description),
            };
            if (lesson && durationSeconds(it.contentDetails?.duration) > LESSON_SECONDS) { longer ??= found; continue; }
            pick = found;
            break;
          }
        }
        pick ??= longer;
      }
    }
    await admin.from('video_lookup_cache').upsert({
      query: cacheKey, video_id: pick?.id ?? null, title: pick?.title ?? null, channel: pick?.channel ?? null, fetched_at: new Date().toISOString(),
    });
    return pick
      ? json({ ok: true, videoId: pick.id, title: pick.title, channel: pick.channel, ...(lesson ? { about: pick.about } : {}) })
      : json({ ok: false, error: 'not_found' });
  } catch (e) {
    console.error('find-video failed', e instanceof Error ? e.message : 'unknown');
    return json({ ok: false, error: 'upstream' });
  }
});
