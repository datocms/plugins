import type { BynderMedia } from '../src/lib/bynderClient';
import type { BynderAsset } from '../src/types';

export const PORTAL = 'https://example.bynder.com';

/** An image as Bynder's API returns one asset (shape read from a real portal) */
export function imageMedia(overrides: Partial<BynderMedia> = {}): BynderMedia {
  return {
    id: '38CA27B5-4658-4BCA-83CD013DD739B2D5',
    idHash: '20bebc863c6dd54',
    name: 'Wave logo',
    type: 'image',
    description: 'The logo on a dark ground',
    copyright: 'Wave',
    tags: ['guidelines', 'logo'],
    extension: ['png'],
    width: 600,
    height: 600,
    fileSize: 21848,
    isPublic: 0,
    archive: 0,
    limited: 0,
    watermarked: 0,
    dateCreated: '2019-10-21T09:58:27Z',
    dateModified: '2025-01-19T08:51:47Z',
    property_Goal: ['BrandAwareness'],
    property_Markets: ['Global', 'EMEA'],
    property_Notes: 'For the web only',
    property_Empty: [],
    thumbnails: {
      mini: `${PORTAL}/asset/38ca27b5/thumbnail/mini-Wave-logo`,
      thul: `${PORTAL}/asset/38ca27b5/thumbnail/thul-Wave-logo`,
      webimage: `${PORTAL}/asset/38ca27b5/thumbnail/webimage-Wave-logo`,
    },
    original: `${PORTAL}/asset/38ca27b5/Wave-logo.png`,
    transformBaseUrl: '',
    activeOriginalFocusPoint: { x: 300, y: 150 },
    ...overrides,
  };
}

export function videoMedia(overrides: Partial<BynderMedia> = {}): BynderMedia {
  return {
    id: '220ADD2F-5DB4-4AEF-BA44AFF6F0BDD374',
    name: 'Homepage tour',
    type: 'video',
    description: '',
    copyright: '',
    tags: [],
    extension: ['mp4'],
    width: 0,
    height: 0,
    fileSize: 65145154,
    archive: 0,
    limited: 0,
    watermarked: 0,
    dateModified: '2024-03-02T10:00:00Z',
    thumbnails: {
      webimage: `${PORTAL}/asset/220add2f/thumbnail/webimage-Homepage-tour`,
    },
    videoPreviewURLs: [`${PORTAL}/asset/220add2f/mp4/Homepage-tour.mp4`],
    ...overrides,
  };
}

/** The stored copy of `imageMedia()` */
export const IMAGE_ASSET: BynderAsset = {
  id: '38CA27B5-4658-4BCA-83CD013DD739B2D5',
  name: 'Wave logo',
  type: 'image',
  description: 'The logo on a dark ground',
  copyright: 'Wave',
  tags: ['guidelines', 'logo'],
  extension: 'png',
  width: 600,
  height: 600,
  fileSize: 21848,
  derivatives: {
    mini: `${PORTAL}/asset/38ca27b5/thumbnail/mini-Wave-logo`,
    thul: `${PORTAL}/asset/38ca27b5/thumbnail/thul-Wave-logo`,
    webimage: `${PORTAL}/asset/38ca27b5/thumbnail/webimage-Wave-logo`,
  },
  originalUrl: `${PORTAL}/asset/38ca27b5/Wave-logo.png`,
  videoPreviewUrls: [],
  transformBaseUrl: null,
  focusPoint: { x: 0.5, y: 0.25 },
  metaproperties: {
    Goal: ['BrandAwareness'],
    Markets: ['Global', 'EMEA'],
    Notes: ['For the web only'],
  },
  dateModified: '2025-01-19T08:51:47Z',
};

/** A fetch that answers by the path and the query of the request */
export function fakeFetch(
  handler: (url: URL, init?: RequestInit) => unknown | Response,
) {
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const result = handler(new URL(String(input)), init);
    if (result instanceof Response) return result;
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}
