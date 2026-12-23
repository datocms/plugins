import type { BynderMedia } from '../src/lib/bynderClient';
import { MOCK_PORTAL } from './mockCtx';

/**
 * A Bynder portal in memory: the frame's `fetch` answers the API calls to
 * `MOCK_PORTAL` from a fixed list of assets, in the shapes a real portal
 * returns. Pictures are SVG data URLs, so nothing leaves the page.
 */

/** What the portal does with a request */
export type BynderMode = 'ok' | 'unauthorized' | 'offline';

let mode: BynderMode = 'ok';

export function setBynderMode(next: BynderMode) {
  mode = next;
}

const HUES = [212, 28, 150, 330, 265, 48, 188, 2, 95, 300];
const SUBJECTS = [
  'Harbour at dawn',
  'Team offsite',
  'Product on marble',
  'Spring campaign hero',
  'Warehouse aisle',
  'Founder portrait',
  'Packaging flat lay',
  'Storefront, Milan',
  'Texture study',
  'Annual report cover',
];
const SIZES: Array<[number, number]> = [
  [1600, 1067],
  [1200, 1200],
  [1080, 1920],
  [2400, 1000],
  [800, 600],
];

function picture(hue: number, width: number, height: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 62%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 38%)"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/><circle cx="${width * 0.7}" cy="${height * 0.35}" r="${Math.min(width, height) * 0.18}" fill="hsl(${hue} 80% 88% / 0.7)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function uuid(index: number): string {
  const hex = (index + 1).toString(16).toUpperCase().padStart(4, '0');
  return `${hex}CA27B-4658-4BCA-83CD013DD739${hex}`;
}

function makeMedia(index: number): BynderMedia {
  const hue = HUES[index % HUES.length];
  const [width, height] = SIZES[index % SIZES.length];
  const subject = SUBJECTS[index % SUBJECTS.length];
  const round = Math.floor(index / SUBJECTS.length);
  const name = round === 0 ? subject : `${subject} ${round + 1}`;
  const id = uuid(index);
  const base = {
    id,
    name,
    description: index % 3 === 0 ? `${subject}, shot for the 2026 campaign.` : '',
    copyright: index % 4 === 0 ? 'Wave Studio' : '',
    tags: index % 2 === 0 ? ['campaign', '2026'] : [],
    archive: 0,
    limited: 0,
    watermarked: 0,
    isPublic: 0,
    dateCreated: `2026-0${(index % 9) + 1}-12T09:00:00Z`,
    dateModified: `2026-0${(index % 9) + 1}-14T09:00:00Z`,
    property_Markets: ['Global'],
  };

  // Every seventh asset is a video, every eleventh a document, every
  // thirteenth a sound: the rest are images
  if (index % 7 === 3) {
    return {
      ...base,
      name: `${name} (film)`,
      type: 'video',
      extension: ['mp4'],
      width: 0,
      height: 0,
      fileSize: 48_500_000 + index * 1000,
      thumbnails: { webimage: picture(hue, 1280, 720), thul: picture(hue, 1280, 720) },
      videoPreviewURLs: [`${MOCK_PORTAL}/asset/${id.toLowerCase()}/mp4/film.mp4`],
    };
  }
  if (index % 11 === 5) {
    return {
      ...base,
      name: `${name} (brief)`,
      type: 'document',
      extension: ['pdf'],
      width: 0,
      height: 0,
      fileSize: 1_240_000,
      thumbnails: {},
      original: `${MOCK_PORTAL}/asset/${id.toLowerCase()}/brief.pdf`,
    };
  }
  if (index % 13 === 8) {
    return {
      ...base,
      name: `${name} (voice-over)`,
      type: 'audio',
      extension: ['mp3'],
      width: 0,
      height: 0,
      fileSize: 3_400_000,
      thumbnails: {},
    };
  }
  return {
    ...base,
    type: 'image',
    extension: [index % 4 === 0 ? 'png' : 'jpg'],
    width,
    height,
    fileSize: 180_000 + index * 37_000,
    thumbnails: {
      mini: picture(hue, width, height),
      thul: picture(hue, width, height),
      webimage: picture(hue, width, height),
    },
    original: `${MOCK_PORTAL}/asset/${id.toLowerCase()}/original.jpg`,
  };
}

/** The assets of the portal, the newest first */
export const LIBRARY: BynderMedia[] = Array.from({ length: 57 }, (_, index) =>
  makeMedia(index),
);

// A long name, to see it shorten in a row and under a card
LIBRARY[2] = {
  ...LIBRARY[2],
  name: 'Product on marble, three-quarter view, soft morning light, retouched for the autumn lookbook (final v7)',
};

/** Changes to single assets after they were picked: archived, renamed… */
const overrides = new Map<string, Partial<BynderMedia> | 'deleted'>();

export function setAssetOverride(
  id: string,
  override: Partial<BynderMedia> | 'deleted',
) {
  overrides.set(id.toUpperCase(), override);
}

function current(media: BynderMedia): BynderMedia | null {
  const override = overrides.get(media.id);
  if (override === 'deleted') return null;
  return override ? { ...media, ...override } : media;
}

function allCurrent(): BynderMedia[] {
  return LIBRARY.map(current).filter((media) => media !== null);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function detail(media: BynderMedia): BynderMedia {
  return {
    ...media,
    transformBaseUrl: '',
    activeOriginalFocusPoint:
      media.type === 'image' && typeof media.width === 'number'
        ? { x: media.width / 2, y: Number(media.height) / 3 }
        : undefined,
  };
}

function list(url: URL): Response {
  const ids = url.searchParams.get('ids');
  if (ids !== null) {
    const wanted = ids.toUpperCase().split(',');
    return json(allCurrent().filter((media) => wanted.includes(media.id)));
  }

  return json(allCurrent().slice(0, 1));
}

function answer(url: URL): Response {
  if (mode === 'unauthorized') {
    return new Response('Invalid or expired token', { status: 401 });
  }
  const path = url.pathname.replace(/\/+$/, '');
  if (path === '/api/v4/media') return list(url);

  const id = decodeURIComponent(path.split('/').pop() ?? '').toUpperCase();
  const media = allCurrent().find((candidate) => candidate.id === id);
  return media
    ? json(detail(media))
    : json({ message: 'Media not found', statuscode: '404' }, 404);
}

const DELAY_MS = 150;

function wait(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    });
  });
}

let installed = false;

/** Answers the calls to the mock portal; every other request goes out */
export function installMockBynder() {
  if (installed) return;
  installed = true;
  const realFetch = window.fetch.bind(window);

  window.fetch = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      window.location.href,
    );
    if (url.origin !== MOCK_PORTAL) return realFetch(input, init);

    await wait(DELAY_MS, init?.signal);
    if (mode === 'offline') throw new TypeError('Failed to fetch');
    return answer(url);
  };
}
