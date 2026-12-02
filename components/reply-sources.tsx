'use client';

import { useEffect, useState } from 'react';
import { BookMarked, ChevronDown, ExternalLink, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';

/** One thing an AI reply was based on. */
export interface ReplySource {
  kind: 'material' | 'document';
  ref?: string;
  title: string;
  url?: string;
  site?: string;
}

/** Keeps only well-formed sources from the server or the database. */
export function readSources(raw: unknown): ReplySource[] {
  if (!Array.isArray(raw)) return [];
  const out: ReplySource[] = [];
  for (const item of raw.slice(0, 10)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    const title = typeof s.title === 'string' ? s.title.slice(0, 200) : '';
    if (!title) continue;
    if (s.kind === 'material') {
      const url = typeof s.url === 'string' && /^https:\/\//.test(s.url) ? s.url : undefined;
      out.push({
        kind: 'material',
        title,
        url,
        ref: typeof s.ref === 'string' && /^S\d$/.test(s.ref) ? s.ref : undefined,
        site: typeof s.site === 'string' ? s.site.slice(0, 120) : undefined,
      });
    } else if (s.kind === 'document') {
      out.push({ kind: 'document', title });
    }
  }
  return out;
}

const SHOW_KEY = 'tasktrack.ai.showSources';
const SHOW_EVENT = 'tasktrack:show-sources';

function readShown(): boolean {
  try {
    return window.localStorage.getItem(SHOW_KEY) === '1';
  } catch {
    return false;
  }
}

/** Hidden by default; the student's choice to show or hide sticks across replies. */
function useShowSources(): [boolean, (v: boolean) => void] {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(readShown());
    const sync = () => setShown(readShown());
    window.addEventListener(SHOW_EVENT, sync);
    return () => window.removeEventListener(SHOW_EVENT, sync);
  }, []);
  const set = (v: boolean) => {
    try {
      window.localStorage.setItem(SHOW_KEY, v ? '1' : '0');
    } catch {
      // not remembered; fine
    }
    setShown(v);
    window.dispatchEvent(new Event(SHOW_EVENT));
  };
  return [shown, set];
}

/** "Sources" under an AI reply: what it was based on, with a show/hide toggle. */
export function ReplySources({ sources }: { sources: ReplySource[] }) {
  const [shown, setShown] = useShowSources();
  const count = sources.length;

  return (
    <div className="mt-2 text-xs">
      <button
        type="button"
        onClick={() => setShown(!shown)}
        aria-expanded={shown}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <BookMarked className="h-3.5 w-3.5" aria-hidden />
        {shown ? 'Hide sources' : count ? `Show sources (${count})` : 'Show sources'}
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', shown && 'rotate-180')} aria-hidden />
      </button>
      {shown && (
        <div className="mt-1 space-y-1 rounded-lg border border-border bg-muted/40 p-2.5">
          {sources.map((s, i) => (
            <div key={i} className="flex items-start gap-2">
              {s.kind === 'material' ? (
                <>
                  <span className="mt-0.5 shrink-0 rounded bg-primary/10 px-1 text-[10px] font-semibold text-primary">
                    {s.ref ?? 'S'}
                  </span>
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="min-w-0 hover:underline">
                      <span className="font-medium">{s.title}</span>
                      {s.site && <span className="text-muted-foreground"> · {s.site}</span>}
                      <ExternalLink className="ml-1 inline h-3 w-3 text-muted-foreground" aria-hidden />
                    </a>
                  ) : (
                    <span className="font-medium">{s.title}</span>
                  )}
                </>
              ) : (
                <>
                  <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span><span className="font-medium">{s.title}</span> <span className="text-muted-foreground">· your upload</span></span>
                </>
              )}
            </div>
          ))}
          <p className="text-muted-foreground">
            {count
              ? 'Anything not marked with a source comes from TaskTrack AI’s general knowledge.'
              : 'No specific source: this answer comes from TaskTrack AI’s general knowledge, so double-check key facts.'}
          </p>
        </div>
      )}
    </div>
  );
}
