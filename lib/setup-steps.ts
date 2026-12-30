import { normalizeFeedUrl } from '@/lib/feed-url';

export const LINK_HELP =
  'That doesn’t look like a ManageBac calendar link. It should start with webcal:// or https://. In ManageBac, open Calendar, then Subscribe to Calendar, and copy the link.';

export type ImportResult = { ok: true; imported: number; pending: boolean } | { ok: false; error: string };

interface ImportCalls {
  connect: (url: string) => Promise<{ ok: boolean; error?: string }>;
  sync: () => Promise<{ ok: boolean; imported?: number; updated?: number }>;
}

/**
 * One tap from pasted link to imported deadlines. The server checks the link is a real,
 * reachable ManageBac calendar before saving it. If only the first import fails, the
 * connection is saved and the background sync (every few minutes) brings the tasks in.
 */
export async function importManageBac(raw: string, { connect, sync }: ImportCalls): Promise<ImportResult> {
  const link = normalizeFeedUrl(raw);
  if (!link.ok) return { ok: false, error: LINK_HELP };
  const connection = await connect(link.url);
  if (!connection.ok) return { ok: false, error: connection.error ?? 'We couldn’t connect that calendar. Please try again.' };
  const first = await sync();
  return { ok: true, imported: first.ok ? (first.imported ?? 0) + (first.updated ?? 0) : 0, pending: !first.ok };
}
