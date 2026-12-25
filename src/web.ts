import { session } from 'electron';
import type { SearchProvider, Source } from './chat-types';

const limit = 1_500_000;
let web: Electron.Session | undefined;

const privateHost =
  /^(localhost|.*\.(localhost|local|internal|lan|home)|\[.*\]|0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/i;
export function isPublicUrl(url: string) {
  try {
    const { protocol, hostname } = new URL(url);
    return (
      /^https?:$/.test(protocol) &&
      hostname.includes('.') &&
      !privateHost.test(hostname)
    );
  } catch {
    return false;
  }
}

// Web requests use a separate in-memory session without the app's cookies.
// The filter also covers redirects, so a page can't point at the local network.
function webSession() {
  if (!web) {
    web = session.fromPartition('unison-web');
    web.webRequest.onBeforeRequest((details, callback) =>
      callback({ cancel: !isPublicUrl(details.url) }),
    );
  }
  return web;
}

async function open(
  url: string,
  signal: AbortSignal | undefined,
  timeout: number,
) {
  const deadline = AbortSignal.timeout(timeout);
  const response = await webSession().fetch(url, {
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    credentials: 'omit',
  });
  if (response.status !== 200)
    throw new Error(new URL(url).hostname + ' returned ' + response.status);
  return response;
}
/** Download a small file, giving up as soon as it turns out to be larger. */
export async function fetchBytes(
  url: string,
  signal: AbortSignal,
  timeout: number,
  most: number,
) {
  const response = await open(url, signal, timeout);
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  while (reader) {
    const part = await reader.read();
    if (part.done) break;
    parts.push(part.value);
    size += part.value.length;
    if (size > most) {
      await reader.cancel().catch(() => {});
      throw new Error('That file is too large.');
    }
  }
  return new Uint8Array(Buffer.concat(parts));
}
export async function fetchText(
  url: string,
  signal: AbortSignal | undefined,
  timeout = 10000,
) {
  const response = await open(url, signal, timeout);
  if (!response.body) return '';
  const type = response.headers.get('content-type') ?? '';
  if (type && !/text|html|xml|json/i.test(type))
    throw new Error('Unsupported page type.');
  const charset = /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? 'utf-8';
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(charset);
  } catch {
    decoder = new TextDecoder();
  }
  const reader = response.body.getReader();
  let text = '';
  while (text.length < limit) {
    const part = await reader.read();
    if (part.done) return text + decoder.decode();
    text += decoder.decode(part.value, { stream: true });
  }
  await reader.cancel().catch(() => {});
  return text;
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  middot: '·',
  deg: '°',
  times: '×',
};
export function decode(text: string) {
  return text.replace(
    /&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi,
    (whole, hex, decimal, name) => {
      if (name) return entities[name.toLowerCase()] ?? whole;
      const code = hex ? parseInt(hex, 16) : Number(decimal);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );
}
export function plain(html: string) {
  return decode(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}
export function pageText(html: string) {
  let body = html.replace(
    /<(script|style|noscript|svg|nav|header|footer|aside|form|template|iframe)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi,
    ' ',
  );
  const main = /<(article|main)\b[^>]*>([\s\S]*)<\/\1>/i.exec(body)?.[2];
  if (main && plain(main).length > 400) body = main;
  return (
    decode(
      body
        .replace(
          /<\/(p|div|li|h\d|tr|section|blockquote|pre)>|<br\s*\/?>/gi,
          '\n',
        )
        .replace(/<[^>]*>/g, ' '),
    )
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      // Skip menu scraps, but keep short lines with figures such as versions.
      .filter((line) => line.length > 30 || /\d/.test(line))
      .join('\n')
  );
}

type Result = Source & { snippet: string };

export function parseDuckDuckGo(html: string): Result[] {
  const results: Result[] = [];
  for (const block of html.split(/<div class="result results_links/).slice(1)) {
    if (/^[^>]*result--ad/.test(block)) continue;
    const link =
      /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(
        block,
      );
    if (!link) continue;
    const href = new URL(decode(link[1]), 'https://duckduckgo.com');
    const url = href.searchParams.get('uddg') ?? href.href;
    if (
      !isPublicUrl(url) ||
      /(^|\.)duckduckgo\.com$/.test(new URL(url).hostname)
    )
      continue;
    const snippet = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block);
    results.push({
      title: plain(link[2]),
      url,
      snippet: plain(snippet?.[1] ?? ''),
    });
  }
  return results;
}
export function parseBing(xml: string): Result[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map(([, item]) => {
      const field = (name: string) =>
        decode(
          new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(item)?.[1] ?? '',
        );
      return {
        title: plain(field('title')),
        url: field('link'),
        snippet: plain(field('description')),
      };
    })
    .filter((result) => isPublicUrl(result.url));
}
function parseWikipedia(json: string): Result[] {
  const pages = JSON.parse(json).query?.pages ?? {};
  return (
    Object.values(pages) as {
      title: string;
      index: number;
      extract?: string;
      fullurl: string;
    }[]
  )
    .sort((a, b) => a.index - b.index)
    .map((page) => ({
      title: page.title + ' - Wikipedia',
      url: page.fullurl,
      snippet: (page.extract ?? '').slice(0, 500),
    }));
}

type Engine = Exclude<SearchProvider, 'Automatic'>;
const engines: Record<
  Engine,
  { url: (query: string) => string; parse: (text: string) => Result[] }
> = {
  DuckDuckGo: {
    url: (query) => 'https://html.duckduckgo.com/html/?q=' + query,
    parse: parseDuckDuckGo,
  },
  Bing: {
    url: (query) => 'https://www.bing.com/search?format=rss&q=' + query,
    parse: parseBing,
  },
  Wikipedia: {
    url: (query) =>
      'https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=5&prop=extracts%7Cinfo&exintro=1&explaintext=1&exlimit=5&inprop=url&format=json&gsrsearch=' +
      query,
    parse: parseWikipedia,
  },
};

// Only Automatic moves on to another provider; a specific choice is respected.
async function find(
  provider: SearchProvider,
  query: string,
  signal: AbortSignal,
) {
  const order =
    provider in engines
      ? [provider as Engine]
      : (Object.keys(engines) as Engine[]);
  let failure = '';
  for (const name of order) {
    try {
      const engine = engines[name];
      const text = await fetchText(
        engine.url(encodeURIComponent(query)),
        signal,
        7000,
      );
      const results = engine.parse(text);
      if (results.length) return results;
      failure ||= name + ' returned no results.';
    } catch (error) {
      if (signal.aborted) throw error;
      failure ||= name + ' is unavailable right now.';
    }
  }
  throw new Error(failure);
}

const cache = new Map<string, { at: number; results: Result[] }>();
/** Search, then read the top pages in parallel so one call is usually enough. */
export async function searchWeb(
  provider: SearchProvider,
  rawQuery: string,
  signal: AbortSignal,
) {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 300);
  if (!query) throw new Error('The search was empty.');
  const key = provider + '\n' + query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.results;
  const seen = new Set<string>();
  const found = (await find(provider, query, signal))
    .filter((result) => !seen.has(result.url) && seen.add(result.url))
    .slice(0, 5);
  const results = await Promise.all(
    found.map(async (result, index) => {
      if (index > 2) return result;
      try {
        const text = pageText(await fetchText(result.url, signal, 3500));
        if (text.length > 200)
          return {
            ...result,
            snippet: (result.snippet + '\n' + text).slice(0, 2200),
          };
      } catch {
        if (signal.aborted) throw new Error('Search stopped.');
      }
      return result;
    }),
  );
  if (cache.size > 50) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), results });
  return results;
}
