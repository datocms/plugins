import type {
  OverrideSeoPreviewCtx,
  SeoPreview,
  SeoPreviewOverride,
} from 'datocms-plugin-sdk';
import { type Frontend, normalizeParameters, type Parameters } from '../types';
import { type Endpoint, postToEndpoint } from './common';

/** The answer of the SEO Previews endpoint of a frontend */
export type SeoPreviewResponse = {
  seoPreview: Partial<SeoPreview> | null;
  /** The key of the request that the endpoint read: `item` when absent */
  basedOn?: 'item' | 'form';
};

const isOptionalText = (value: unknown) =>
  value === undefined || value === null || typeof value === 'string';

/** The check of each key that an endpoint can give, in its preview */
const SEO_PREVIEW_CHECKS: Record<
  keyof SeoPreview,
  (value: unknown) => boolean
> = {
  title: isOptionalText,
  description: isOptionalText,
  imageUrl: isOptionalText,
  url: (value) => value === undefined || typeof value === 'string',
  twitterCard: (value) =>
    value === undefined ||
    value === 'summary' ||
    value === 'summary_large_image',
};

const SEO_PREVIEW_KEYS = Object.keys(
  SEO_PREVIEW_CHECKS,
) as (keyof SeoPreview)[];

function isValidSeoPreview(data: unknown): data is Partial<SeoPreview> {
  return (
    typeof data === 'object' &&
    data !== null &&
    SEO_PREVIEW_KEYS.every((key) =>
      SEO_PREVIEW_CHECKS[key](Reflect.get(data, key)),
    )
  );
}

export function isValidSeoPreviewResponse(
  data: unknown,
): data is SeoPreviewResponse {
  if (typeof data !== 'object' || !data || !('seoPreview' in data)) {
    return false;
  }

  const basedOn: unknown = Reflect.get(data, 'basedOn');

  if (basedOn !== undefined && basedOn !== 'item' && basedOn !== 'form') {
    return false;
  }

  return data.seoPreview === null || isValidSeoPreview(data.seoPreview);
}

/** Only the known keys go to the cms, not the other keys of the answer */
function pickSeoPreview(seoPreview: Partial<SeoPreview>): Partial<SeoPreview> {
  return Object.fromEntries(
    SEO_PREVIEW_KEYS.filter((key) => seoPreview[key] !== undefined).map(
      (key) => [key, seoPreview[key]],
    ),
  );
}

// The cms calls this hook in the boot frame of the plugin. That frame stays
// open for the session, thus these maps keep their values between calls.

/**
 * The entries of the endpoints that read the saved record, by frontend,
 * record version, locale and field. `null` is an endpoint that gave no
 * preview. A failure is not in the map, thus the next call tries again.
 */
const savedVersionEntries = new Map<string, SeoPreviewOverride | null>();

/** The slots of the endpoints whose last answer read the form */
const formSlots = new Set<string>();

type EntryResult = SeoPreviewOverride | null | typeof SUPERSEDED;

type RequestInProgress = {
  savedVersionKey: string;
  controller: AbortController;
  promise: Promise<EntryResult>;
};

/** The request in progress of each slot: frontend, record, field and locale */
const requestsInProgress = new Map<string, RequestInProgress>();

/** The record id of a record that the user did not save yet */
const NEW_RECORD = 'new-record';

/** A newer call of the hook aborted this request */
const SUPERSEDED = Symbol('superseded');

type FrontendWithSeoPreview = Frontend & { seoPreview: Endpoint };

function hasSeoPreview(frontend: Frontend): frontend is FrontendWithSeoPreview {
  return !frontend.disabled && Boolean(frontend.seoPreview);
}

async function fetchEntry(
  frontend: FrontendWithSeoPreview,
  payload: string,
  slotKey: string,
  savedVersionKey: string,
  signal: AbortSignal,
): Promise<EntryResult> {
  try {
    const response = await postToEndpoint(
      frontend.seoPreview,
      payload,
      { endpointName: 'SEO Previews endpoint', frontendName: frontend.name },
      signal,
    );

    if (signal.aborted) {
      return SUPERSEDED;
    }

    if (!isValidSeoPreviewResponse(response)) {
      throw new Error(
        `[Web Previews] SEO Previews endpoint for frontend "${frontend.name}" returned an invalid payload!`,
      );
    }

    const basedOnItem = response.basedOn !== 'form';
    const entry: SeoPreviewOverride | null = response.seoPreview
      ? {
          ...pickSeoPreview(response.seoPreview),
          label: frontend.name,
          ...(basedOnItem ? { savedVersionOnly: true } : {}),
        }
      : null;

    // An answer from the saved record changes only with a new save
    if (basedOnItem) {
      formSlots.delete(slotKey);
      savedVersionEntries.set(savedVersionKey, entry);
    } else {
      formSlots.add(slotKey);
    }

    return entry;
  } catch (error) {
    if (signal.aborted) {
      return SUPERSEDED;
    }

    console.error(error);
    return null;
  }
}

/** Starts a request for the slot, and aborts the older request of the slot */
function startRequest(
  frontend: FrontendWithSeoPreview,
  payload: string,
  slotKey: string,
  savedVersionKey: string,
): Promise<EntryResult> {
  requestsInProgress.get(slotKey)?.controller.abort();

  const controller = new AbortController();
  const promise = fetchEntry(
    frontend,
    payload,
    slotKey,
    savedVersionKey,
    controller.signal,
  );
  const request = { savedVersionKey, controller, promise };
  requestsInProgress.set(slotKey, request);

  void promise.then(() => {
    if (requestsInProgress.get(slotKey) === request) {
      requestsInProgress.delete(slotKey);
    }
  });

  return promise;
}

async function entryOfFrontend(
  frontend: FrontendWithSeoPreview,
  payload: string,
  ctx: OverrideSeoPreviewCtx,
): Promise<EntryResult> {
  const slotKey = JSON.stringify([
    frontend.name,
    frontend.seoPreview.apiEndpointUrl,
    ctx.environment,
    ctx.item?.id ?? NEW_RECORD,
    ctx.field.id,
    ctx.locale,
  ]);
  const savedVersionKey = JSON.stringify([
    slotKey,
    ctx.item?.meta.current_version ?? NEW_RECORD,
  ]);

  const savedVersionEntry = savedVersionEntries.get(savedVersionKey);
  if (savedVersionEntry !== undefined) {
    return savedVersionEntry;
  }

  // An endpoint that reads the saved record gives the same answer to each
  // call: share the request in progress, so a slow endpoint can answer
  const inProgress = requestsInProgress.get(slotKey);
  if (
    inProgress?.savedVersionKey === savedVersionKey &&
    !formSlots.has(slotKey)
  ) {
    const shared = await inProgress.promise;

    // An endpoint that reads the form answered for older form values
    if (!formSlots.has(slotKey)) {
      return shared;
    }
  }

  // The cms debounces the calls, but an older request can still be slower
  // than a newer one: only the newest answer counts
  return startRequest(frontend, payload, slotKey, savedVersionKey);
}

/**
 * Asks each frontend with SEO Previews for its preview of the SEO field. The
 * entries keep the order of the frontends in the settings.
 */
export async function loadSeoPreviews(
  preview: SeoPreview,
  ctx: OverrideSeoPreviewCtx,
): Promise<SeoPreviewOverride[] | undefined> {
  const { frontends } = normalizeParameters(
    ctx.plugin.attributes.parameters as Parameters,
  );
  const seoFrontends = frontends.filter(hasSeoPreview);

  if (seoFrontends.length === 0) {
    return undefined;
  }

  const payload = JSON.stringify({
    item: ctx.item,
    itemType: ctx.itemType,
    currentUser: ctx.currentUser,
    siteId: ctx.site.id,
    environmentId: ctx.environment,
    locale: ctx.locale,
    field: ctx.field,
    form: {
      changed: ctx.isFormDirty,
      item: ctx.formItem,
      seoPreview: preview,
    },
  });

  const results = await Promise.all(
    seoFrontends.map((frontend) => entryOfFrontend(frontend, payload, ctx)),
  );

  // A newer call of the hook gives the entries that the cms shows
  if (results.includes(SUPERSEDED)) {
    return undefined;
  }

  const entries = results.filter(
    (result): result is SeoPreviewOverride =>
      result !== null && result !== SUPERSEDED,
  );

  return entries.length > 0 ? entries : undefined;
}
