'use client';

import { supabase } from '@/lib/supabase/client';

export type VideoLookup =
  | { ok: true; videoId: string; title: string; channel: string }
  | { ok: false; reason: 'not_configured' | 'not_found' | 'rate_limited' | 'error' };

const memo = new Map<string, VideoLookup>();

/** One embeddable, educational YouTube video for a search, chosen on the server. */
export async function findVideo(search: string): Promise<VideoLookup> {
  const key = search.trim().toLowerCase();
  const hit = memo.get(key);
  if (hit) return hit;
  try {
    const { data, error } = await supabase.functions.invoke('find-video', { body: { search } });
    if (error || !data) return { ok: false, reason: 'error' };
    const d = data as { ok?: boolean; videoId?: string; title?: string; channel?: string; error?: string };
    let out: VideoLookup;
    if (d.ok && d.videoId && /^[A-Za-z0-9_-]{11}$/.test(d.videoId)) {
      out = { ok: true, videoId: d.videoId, title: d.title ?? '', channel: d.channel ?? '' };
    } else {
      const r = d.error;
      out = { ok: false, reason: r === 'not_configured' || r === 'not_found' || r === 'rate_limited' ? r : 'error' };
    }
    if (out.ok || out.reason === 'not_found') memo.set(key, out);
    return out;
  } catch {
    return { ok: false, reason: 'error' };
  }
}

/** Privacy-enhanced embed: no tracking cookies until play, related videos limited to the same channel. */
export function embedUrl(videoId: string, origin?: string): string {
  // enablejsapi lets the page hear when the video ends, to move on to the next one.
  const o = origin ? `&origin=${encodeURIComponent(origin)}` : '';
  return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1${o}`;
}

export interface ShortVideo {
  videoId: string;
  title: string;
  channel: string;
}

export type ShortsPage =
  | { ok: true; videos: ShortVideo[]; nextPageToken: string | null }
  | { ok: false; reason: 'premium' | 'not_configured' | 'rate_limited' | 'error' };

/** A page of YouTube Shorts for the scrollable feed (Premium and Max; checked on the server). */
export async function findShorts(search: string, pageToken?: string | null): Promise<ShortsPage> {
  try {
    const { data, error } = await supabase.functions.invoke('find-video', {
      body: { search, mode: 'shorts', pageToken: pageToken ?? undefined },
    });
    const d = (data ?? {}) as { ok?: boolean; videos?: unknown; nextPageToken?: unknown; error?: string };
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return { ok: false, reason: status === 403 ? 'premium' : 'error' };
    }
    if (d.ok && Array.isArray(d.videos)) {
      const videos = (d.videos as ShortVideo[]).filter((v) => typeof v?.videoId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(v.videoId));
      return { ok: true, videos, nextPageToken: typeof d.nextPageToken === 'string' ? d.nextPageToken : null };
    }
    const r = d.error;
    return { ok: false, reason: r === 'premium' || r === 'not_configured' || r === 'rate_limited' ? r : 'error' };
  } catch {
    return { ok: false, reason: 'error' };
  }
}
