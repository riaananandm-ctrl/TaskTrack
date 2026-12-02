#!/usr/bin/env node
/**
 * Turns a trusted study website (e.g. a teacher's IB site) into short passages for
 * the study_sources table, so TaskTrack AI can answer from it and cite it.
 *
 *   node scripts/prepare-study-source.mjs <start-url> [--site "Name"] [--subject "Biology"] [--max 40]
 *
 * It reads the start page and pages it links to on the same site (up to --max),
 * strips menus and scripts, splits the text into ~1,200-character passages, and
 * prints JSON rows: { site, url, title, subject, content }. Load them with an
 * INSERT into public.study_sources. Only https pages are read. Respect the site's
 * terms: use it only with the owner's permission.
 */

const args = process.argv.slice(2);
const start = args.find((a) => /^https:\/\//.test(a));
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
if (!start) {
  console.error('Usage: node scripts/prepare-study-source.mjs <https-url> [--site "Name"] [--subject "Subject"] [--max 40]');
  process.exit(1);
}

const origin = new URL(start).origin;
const site = opt('site', new URL(start).hostname).slice(0, 120);
const subject = opt('subject', null);
const max = Math.min(Math.max(Number(opt('max', 40)) || 40, 1), 200);
const PASSAGE = 1200;

function decode(s) {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function pageText(html) {
  const body = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|form)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decode(body).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
}

function titleOf(html, url) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const t = m ? decode(m[1].replace(/<[^>]+>/g, '')).trim() : '';
  return (t || new URL(url).pathname).slice(0, 200);
}

function links(html, base) {
  const out = new Set();
  for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], base);
      if (u.origin === origin && u.protocol === 'https:' && !/\.(pdf|jpe?g|png|gif|zip|docx?|pptx?|mp4|mp3)$/i.test(u.pathname)) {
        u.hash = '';
        out.add(u.toString());
      }
    } catch {
      // not a usable link
    }
  }
  return [...out];
}

function passages(text) {
  const paras = text.split(/\n{2,}/).map((p) => p.trim()).filter((p) => p.length > 40);
  const out = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > PASSAGE && cur) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n\n${p}` : p.slice(0, PASSAGE * 2);
  }
  if (cur) out.push(cur);
  return out.map((p) => p.slice(0, 3900));
}

const queue = [start];
const seen = new Set();
const rows = [];
while (queue.length && seen.size < max) {
  const url = queue.shift();
  if (seen.has(url)) continue;
  seen.add(url);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'TaskTrack-study-source/1.0' }, redirect: 'follow' });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.includes('text/html')) continue;
    const html = await res.text();
    const title = titleOf(html, url);
    for (const content of passages(pageText(html))) rows.push({ site, url, title, subject, content });
    for (const l of links(html, url)) if (!seen.has(l)) queue.push(l);
  } catch (e) {
    console.error(`Skipped ${url}: ${e instanceof Error ? e.message : 'error'}`);
  }
}

console.error(`Read ${seen.size} page(s), made ${rows.length} passage(s).`);
console.log(JSON.stringify(rows, null, 2));
