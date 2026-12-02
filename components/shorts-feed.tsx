'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Pause, Play } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { embedUrl, findShorts, type ShortVideo } from '@/lib/videos';

/**
 * A vertical, swipeable feed of YouTube Shorts about the session's topics (Premium and Max).
 * Only the Short on screen has a player; the rest show a thumbnail. A see-through layer
 * sits over the player so swipes scroll the feed, and a tap pauses or plays.
 */

interface Source {
  search: string;
  pageToken: string | null;
  done: boolean;
}

type FeedError = 'premium' | 'rate_limited' | 'not_configured' | 'error' | 'empty';

export function ShortsFeed({ open, onOpenChange, searches }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  searches: string[];
}) {
  const [items, setItems] = useState<ShortVideo[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<FeedError | null>(null);
  const [paused, setPaused] = useState(false);
  const sources = useRef<Source[]>([]);
  const turn = useRef(0);
  const seen = useRef(new Set<string>());
  const busy = useRef(false);
  const scroller = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLIFrameElement | null>(null);

  // Take turns between the session's topics, one page at a time.
  const loadMore = useCallback(async () => {
    if (busy.current) return;
    const live = sources.current.filter((s) => !s.done);
    if (live.length === 0) return;
    busy.current = true;
    setLoading(true);
    try {
      for (let tries = 0; tries < live.length; tries++) {
        const pending = sources.current.filter((s) => !s.done);
        if (pending.length === 0) break;
        const src = pending[turn.current++ % pending.length];
        const page = await findShorts(src.search, src.pageToken);
        if (!page.ok) {
          if (page.reason !== 'error') {
            setError(page.reason);
            sources.current.forEach((s) => { s.done = true; });
            break;
          }
          src.done = true;
          continue;
        }
        src.pageToken = page.nextPageToken;
        if (!page.nextPageToken) src.done = true;
        const fresh = page.videos.filter((v) => !seen.current.has(v.videoId));
        fresh.forEach((v) => seen.current.add(v.videoId));
        if (fresh.length > 0) {
          setItems((prev) => [...prev, ...fresh]);
          break;
        }
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, []);

  // Start fresh each time the feed opens.
  useEffect(() => {
    if (!open) return;
    const unique = Array.from(new Set(searches.map((s) => s.trim()).filter(Boolean))).slice(0, 8);
    sources.current = unique.map((search) => ({ search, pageToken: null, done: false }));
    turn.current = 0;
    seen.current = new Set();
    setItems([]);
    setActive(0);
    setError(null);
    setPaused(false);
    void loadMore();
  }, [open, searches, loadMore]);

  // Which Short is on screen.
  useEffect(() => {
    const root = scroller.current;
    if (!root || items.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            const i = Number((e.target as HTMLElement).dataset.index);
            if (!Number.isNaN(i)) {
              setActive(i);
              setPaused(false);
            }
          }
        }
      },
      { root, threshold: 0.6 }
    );
    root.querySelectorAll('[data-index]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items.length]);

  // Fetch more before the student reaches the end.
  useEffect(() => {
    if (open && items.length > 0 && active >= items.length - 3 && !error) void loadMore();
  }, [active, items.length, open, error, loadMore]);

  // If nothing came back at all, say so.
  useEffect(() => {
    if (open && !loading && items.length === 0 && !error && sources.current.length > 0 && sources.current.every((s) => s.done)) {
      setError('empty');
    }
  }, [open, loading, items.length, error]);

  const scrollTo = (i: number) => {
    const el = scroller.current?.querySelector<HTMLElement>(`[data-index="${i}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const togglePlay = () => {
    const func = paused ? 'playVideo' : 'pauseVideo';
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*');
    setPaused(!paused);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); scrollTo(Math.min(active + 1, items.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); scrollTo(Math.max(active - 1, 0)); }
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : undefined;
  const message =
    error === 'premium' ? 'The Shorts feed is part of Premium and Max.'
      : error === 'rate_limited' ? 'You’ve watched a lot today! The Shorts feed is back tomorrow.'
        : error === 'not_configured' ? 'In-app videos aren’t switched on yet.'
          : error === 'empty' ? 'Couldn’t find Shorts for this topic.'
            : error === 'error' ? 'Something went wrong loading Shorts.' : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="h-[min(92vh,860px)] w-[min(94vw,420px)] max-w-none gap-0 overflow-hidden border-0 bg-black p-0 text-white"
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="sr-only">Shorts</DialogTitle>
        <DialogDescription className="sr-only">Swipe or use the arrow keys to move between Shorts. Tap to pause.</DialogDescription>

        <div ref={scroller} className="h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain [scrollbar-width:none]">
          {items.map((v, i) => (
            <section key={v.videoId} data-index={i} className="relative h-full w-full snap-start snap-always">
              {i === active ? (
                <iframe
                  ref={frame}
                  src={embedUrl(v.videoId, origin) + '&loop=1&playlist=' + v.videoId}
                  title={v.title || 'YouTube Short'}
                  className="absolute inset-0 h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover opacity-60"
                />
              )}
              {/* Swipes scroll the feed; a tap pauses or plays. */}
              <button
                type="button"
                aria-label={paused ? 'Play' : 'Pause'}
                onClick={togglePlay}
                className="absolute inset-0 z-10 flex items-center justify-center"
              >
                {i === active && paused && <Play className="h-14 w-14 drop-shadow-lg" />}
                {i === active && !paused && <Pause className="h-14 w-14 opacity-0" />}
              </button>
              <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/80 to-transparent p-4 pr-16">
                <p className="line-clamp-2 text-sm font-semibold">{v.title}</p>
                <p className="text-xs text-white/70">{v.channel}</p>
              </div>
            </section>
          ))}

          {(loading || message) && (
            <section className="flex h-full w-full snap-start flex-col items-center justify-center gap-3 p-6 text-center">
              {loading && !message && <Loader2 className="h-7 w-7 animate-spin text-white/80" />}
              {message && <p className="text-sm text-white/90">{message}</p>}
            </section>
          )}
        </div>

        {items.length > 0 && (
          <div className="absolute right-3 top-1/2 z-30 flex -translate-y-1/2 flex-col gap-2">
            <button type="button" aria-label="Previous Short" onClick={() => scrollTo(Math.max(active - 1, 0))}
              disabled={active === 0}
              className="rounded-full bg-white/15 p-2 backdrop-blur hover:bg-white/25 disabled:opacity-30">
              <ChevronUp className="h-5 w-5" />
            </button>
            <button type="button" aria-label="Next Short" onClick={() => scrollTo(Math.min(active + 1, items.length - 1))}
              disabled={active >= items.length - 1}
              className="rounded-full bg-white/15 p-2 backdrop-blur hover:bg-white/25 disabled:opacity-30">
              <ChevronDown className="h-5 w-5" />
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
