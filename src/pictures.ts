import { decode, fetchBytes, fetchText, isPublicUrl, plain } from './web';
import type { Picture, SearchProvider } from './chat-types';

type Found = { title: string; page: string; image: string; thumbnail: string };

const wanted = 4;
// Pictures are saved inside the chat, so large originals use a thumbnail.
const largest = 700_000;

/** Tell the format from the data itself; servers often name it wrongly. */
export function imageType(data: Uint8Array) {
  const text = (from: number, to: number) =>
    String.fromCharCode(...data.subarray(from, to));
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    return 'image/jpeg';
  if (data[0] === 0x89 && text(1, 4) === 'PNG') return 'image/png';
  if (text(0, 4) === 'GIF8') return 'image/gif';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  return '';
}

export function parseBingPictures(html: string): Found[] {
  return [...html.matchAll(/class="iusc"[^>]*?\sm="([^"]+)"/g)].flatMap(
    ([, data]) => {
      try {
        const item = JSON.parse(decode(data)) as Record<string, string>;
        const found = {
          title: plain(item.t ?? '') || 'Picture',
          page: item.purl ?? '',
          image: item.murl ?? '',
          thumbnail: item.turl ?? '',
        };
        return isPublicUrl(found.page) && isPublicUrl(found.image)
          ? [found]
          : [];
      } catch {
        return [];
      }
    },
  );
}
export function parseCommons(json: string): Found[] {
  const pages = JSON.parse(json).query?.pages ?? {};
  return (
    Object.values(pages) as {
      title: string;
      index: number;
      imageinfo?: { thumburl?: string; url: string; descriptionurl: string }[];
    }[]
  )
    .sort((a, b) => a.index - b.index)
    .flatMap(({ title, imageinfo }) => {
      const info = imageinfo?.[0];
      if (!info) return [];
      const image = info.thumburl ?? info.url;
      return [
        {
          title: title.replace(/^File:|\.\w+$/g, ''),
          page: info.descriptionurl,
          image,
          thumbnail: image,
        },
      ];
    });
}

const engines = {
  Bing: {
    url: (query: string) =>
      'https://www.bing.com/images/async?first=0&count=20&adlt=strict&q=' +
      query,
    parse: parseBingPictures,
  },
  'Wikimedia Commons': {
    url: (query: string) =>
      'https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=8&prop=imageinfo&iiprop=url&iiurlwidth=800&format=json&gsrsearch=filetype:bitmap%20' +
      query,
    parse: parseCommons,
  },
};

async function download(found: Found, signal: AbortSignal): Promise<Picture> {
  let failure: unknown;
  for (const url of new Set([found.image, found.thumbnail])) {
    if (!isPublicUrl(url)) continue;
    try {
      const data = await fetchBytes(url, signal, 6000, largest);
      const type = imageType(data);
      if (!type) throw new Error('That file isn’t a picture.');
      return {
        title: found.title.slice(0, 160),
        page: found.page,
        source: `data:${type};base64,${Buffer.from(data).toString('base64')}`,
      };
    } catch (error) {
      signal.throwIfAborted();
      failure = error;
    }
  }
  throw failure ?? new Error('That picture is unavailable.');
}

/** Find pictures and fetch them, so the chat window itself stays offline. */
export async function findPictures(
  provider: SearchProvider,
  rawQuery: string,
  signal: AbortSignal,
): Promise<Picture[]> {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!query) throw new Error('The picture search was empty.');
  const order: (keyof typeof engines)[] =
    provider === 'Wikipedia'
      ? ['Wikimedia Commons']
      : provider === 'Bing'
        ? ['Bing']
        : ['Bing', 'Wikimedia Commons'];
  let failure = 'No pictures were found.';
  for (const name of order) {
    try {
      const text = await fetchText(
        engines[name].url(encodeURIComponent(query)),
        signal,
        8000,
      );
      const seen = new Set<string>();
      const found = engines[name]
        .parse(text)
        .filter(({ image }) => !seen.has(image) && seen.add(image))
        .slice(0, wanted * 2);
      // Fetch a few spares, because some sites refuse to hand out pictures.
      const pictures = (
        await Promise.allSettled(found.map((item) => download(item, signal)))
      ).flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []));
      signal.throwIfAborted();
      if (pictures.length) return pictures.slice(0, wanted);
    } catch {
      signal.throwIfAborted();
      failure = name + ' picture search is unavailable right now.';
    }
  }
  throw new Error(failure);
}

/** What to look for when a message plainly asks for a picture of something. */
export function pictureQuery(message: string) {
  const match =
    /\b(?:find|show|get|give|search|look|fetch|see|want|need|send)\b[^.?!\n]{0,40}?\b(?:pictures?|photos?|images?|pics?)\b\s+(?:of|for|with|showing)\s+([^\n]{2,120})/i.exec(
      message,
    );
  return match?.[1].replace(/[\s.?!]+$|\s+please\b.*$/gi, '').trim() ?? '';
}
