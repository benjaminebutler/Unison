import type {
  CatalogModel,
  CatalogSort,
  CatalogSource,
  DownloadOption,
} from './chat-types';
import { decode, fetchText, plain } from './web';

const hub = 'https://huggingface.co/api/models';
const library = 'https://ollama.com';

function count(value: number) {
  return new Intl.NumberFormat('en', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}
const units: Record<string, number> = {
  K: 1e3,
  M: 1e6,
  G: 1e9,
  B: 1e9,
  T: 1e12,
};
function amount(text: string) {
  const match = /([\d.]+)\s*([KMBT])/i.exec(text);
  return match ? Number(match[1]) * units[match[2].toUpperCase()] : 0;
}
// A 4-bit file needs a little over half a byte per parameter.
const fourBit = 0.6;

const cache = new Map<string, { at: number; value: Promise<unknown> }>();
function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.value as Promise<T>;
  const value = load().catch((error) => {
    cache.delete(key);
    throw error;
  });
  if (cache.size > 100) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
  return value;
}
async function get(url: string, site: string) {
  try {
    return await fetchText(url, undefined, 15000);
  } catch {
    throw new Error(
      'Could not reach ' + site + '. Check your connection and try again.',
    );
  }
}

export function searchCatalog(
  source: CatalogSource,
  rawQuery: string,
  sort: CatalogSort,
  limit: number,
) {
  const query = rawQuery.trim().slice(0, 120);
  return cached([source, sort, limit, query.toLowerCase()].join('\n'), () =>
    source === 'Ollama'
      ? searchOllama(query, sort)
      : searchHub(query, sort, Math.min(limit, 400)),
  );
}
const hubSort: Record<CatalogSort, string> = {
  Trending: 'trendingScore',
  'Most downloaded': 'downloads',
  Newest: 'createdAt',
};
async function searchHub(
  query: string,
  sort: CatalogSort,
  limit: number,
): Promise<CatalogModel[]> {
  const params = new URLSearchParams([
    ['filter', 'gguf'],
    ['filter', 'conversational'],
    ['sort', hubSort[sort]],
    ['limit', String(limit)],
    ...['gguf', 'downloads', 'likes', 'gated', 'pipeline_tag'].map((name) => [
      'expand[]',
      name,
    ]),
  ]);
  if (query) params.set('search', query);
  const models = JSON.parse(await get(hub + '?' + params, 'Hugging Face')) as {
    id: string;
    gated: boolean | string;
    pipeline_tag?: string;
    downloads: number;
    likes: number;
    gguf?: { total?: number };
  }[];
  // Gated repositories need an account, so they can't be downloaded here.
  return models
    .filter(
      ({ gated, pipeline_tag: task }) =>
        // Leave out speech, ranking and other models that can't chat.
        !gated && (!task || /^(text-generation|.*text-to-text)$/.test(task)),
    )
    .map((model) => {
      const parameters = model.gguf?.total ?? 0;
      return {
        source: 'Hugging Face',
        id: model.id,
        page: 'https://huggingface.co/' + model.id,
        detail: [
          parameters && count(parameters) + ' parameters',
          count(model.downloads) + ' downloads',
          count(model.likes) + ' likes',
        ]
          .filter(Boolean)
          .join(' · '),
        estimate: parameters * fourBit,
      };
    });
}
async function searchOllama(
  query: string,
  sort: CatalogSort,
): Promise<CatalogModel[]> {
  const html = await get(
    library +
      '/search?' +
      new URLSearchParams({
        q: query,
        ...(sort === 'Newest' ? { o: 'newest' } : {}),
      }),
    'the Ollama library',
  );
  const models: CatalogModel[] = [];
  const popularity = new Map<CatalogModel, number>();
  for (const block of html.split(/<li\s/).slice(1)) {
    const id = /href="\/(?:library\/)?([\w./-]+)"/.exec(block)?.[1];
    if (!id) continue;
    const tags = [...block.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((m) =>
      decode(m[1]).trim(),
    );
    // Models list how many versions they have; page links don't.
    if (!tags.some((tag) => /^\d+ tags?$/.test(tag))) continue;
    // Sizes are lowercase; download counts such as 9.5M are not.
    // Cloud-only entries have no sizes and can't run on this PC.
    const sizes = tags.filter((tag) => /^e?[\d.]+x?[\d.]*[mb](-|$)/.test(tag));
    if (tags.includes('embedding') || (tags.includes('cloud') && !sizes.length))
      continue;
    const downloads = /title="([\d,]+) downloads"/.exec(block)?.[1];
    const parameters = sizes.map(amount).filter(Boolean);
    const model: CatalogModel = {
      source: 'Ollama',
      id,
      page: library + /href="([^"]+)"/.exec(block)![1],
      detail: [
        sizes.slice(0, 6).join(', '),
        tags
          .filter((t) => /^(vision|tools|thinking|audio)$/.test(t))
          .join(', '),
        downloads &&
          count(Number(downloads.replaceAll(',', ''))) + ' downloads',
        plain(/<p[^>]*>([\s\S]*?)<\/p>/.exec(block)?.[1] ?? ''),
      ]
        .filter(Boolean)
        .join(' · '),
      estimate: parameters.length ? Math.min(...parameters) * fourBit : 0,
    };
    popularity.set(model, Number(downloads?.replaceAll(',', '') ?? 0));
    models.push(model);
  }
  if (sort === 'Most downloaded')
    models.sort((a, b) => popularity.get(b)! - popularity.get(a)!);
  return models;
}

export function downloadOptions(source: CatalogSource, id: string) {
  if (!/^[\w.-]+(\/[\w.-]+)?$/.test(id)) throw new Error('Unknown model.');
  return cached('options\n' + source + '\n' + id, () =>
    source === 'Ollama' ? ollamaOptions(id) : hubOptions(id),
  );
}
function quality(quant: string) {
  if (/^(BF|F)(16|32)/.test(quant)) return 'Full precision';
  const bits = Number(/(\d+)/.exec(quant)?.[1] ?? 0);
  if (!bits) return '';
  if (bits <= 2) return 'Smallest, lowest quality';
  if (bits === 3) return 'Small, lower quality';
  if (bits === 4) return 'Balanced';
  return bits < 8 ? 'Higher quality' : 'Near original';
}
export async function hubOptions(id: string): Promise<DownloadOption[]> {
  const files = JSON.parse(
    await get(`${hub}/${id}/tree/main`, 'Hugging Face'),
  ) as { type: string; path: string; size: number }[];
  const models = files
    .filter(
      (file) =>
        /\.gguf$/i.test(file.path) &&
        // Skip split files, which Ollama can't pull, and companion files.
        !/-\d{5}-of-\d{5}|mmproj|imatrix|(^|[-_.])(dflash|draft|mtp|eagle)/i.test(
          file.path,
        ),
    )
    .map((file) => {
      const base = file.path.replace(/\.gguf$/i, '');
      const quant =
        /(?:^|[-_.])((?:UD-)?(?:I?Q\d\w*|BF16|F16|F32|NVFP4))$/i.exec(
          base,
        )?.[1] ?? '';
      return { file, base, quant };
    });
  const options = models.map(({ file, base, quant }) => {
    const unique =
      quant &&
      models.filter((m) => m.quant.toLowerCase() === quant.toLowerCase())
        .length === 1;
    return {
      name: `hf.co/${id}:${unique ? quant : file.path}`,
      label: unique ? quant : base,
      note: quality(quant.replace(/^UD-/i, '').toUpperCase()),
      size: file.size,
    };
  });
  return options.sort((a, b) => a.size - b.size);
}
async function ollamaOptions(id: string): Promise<DownloadOption[]> {
  const path = id.includes('/') ? id : 'library/' + id;
  const html = await get(`${library}/${path}/tags`, 'the Ollama library');
  const options = new Map<string, DownloadOption>();
  // Every tag links to its page, followed by its download size.
  for (const block of html.split('<a href="/').slice(1)) {
    const name = /^(?:library\/)?([\w./-]+:[\w.-]+)"/.exec(block)?.[1];
    const size = /([\d.]+)\s?([KMGT])B\b/.exec(
      plain(block.replace(/^[^>]*>/, '')),
    );
    if (!name || !size || options.has(name)) continue;
    const label = name.slice(name.indexOf(':') + 1);
    const quant = /(?:^|-)((?:i?q\d|fp16|bf16|nvfp4)\w*)$/i.exec(label)?.[1];
    options.set(name, {
      name,
      label,
      note: quant
        ? quality(quant.toUpperCase().replace(/^FP/, 'F'))
        : label === 'latest'
          ? 'Default'
          : '',
      size: Number(size[1]) * units[size[2]],
    });
  }
  // The library's default builds come first, then every other version.
  const isDefault = (option: DownloadOption) =>
    !option.note || option.note === 'Default';
  return [...options.values()].sort(
    (a, b) => Number(isDefault(b)) - Number(isDefault(a)) || a.size - b.size,
  );
}
