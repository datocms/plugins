import { DETAIL_CONCURRENCY, IDS_PER_REQUEST } from '../constants';
import type { BynderConnection } from '../types';
import { isRecord } from './parameters';

/**
 * An asset as Bynder's API returns it. Only the ID is certain: the plugin
 * reads every other property through `assetFromMedia`, which checks its type.
 */
export type BynderMedia = Record<string, unknown> & { id: string };

export type BynderClientErrorCode = 'network' | 'http' | 'invalid-response';

export class BynderClientError extends Error {
  readonly code: BynderClientErrorCode;
  /** The HTTP status, when Bynder answered */
  readonly status?: number;

  constructor(code: BynderClientErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'BynderClientError';
    this.code = code;
    this.status = status;
  }
}

function isMedia(value: unknown): value is BynderMedia {
  return isRecord(value) && typeof value.id === 'string' && value.id !== '';
}

function mediaList(value: unknown): BynderMedia[] {
  if (!Array.isArray(value)) {
    throw new BynderClientError(
      'invalid-response',
      "Bynder's answer isn't a list of assets.",
    );
  }
  return value.filter(isMedia);
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** Bynder's IDs are upper case in its API and lower case in its URLs */
export function sameAssetId(left: string, right: string): boolean {
  return left.toUpperCase() === right.toUpperCase();
}

/** Reads assets from the API of one Bynder portal, with a bearer token */
export class BynderClient {
  private readonly portalUrl: string;
  private readonly token: string;

  constructor(connection: BynderConnection) {
    this.portalUrl = connection.portalUrl.replace(/\/+$/, '');
    this.token = connection.token;
  }

  private async request(
    path: string,
    params: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const query = new URLSearchParams(params).toString();
    const url = `${this.portalUrl}/api/v4${path}${query ? `?${query}` : ''}`;

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${this.token}` },
        signal,
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new BynderClientError('network', "Couldn't reach Bynder.");
    }

    if (!response.ok) {
      throw new BynderClientError(
        'http',
        `Bynder answered with the status ${response.status}.`,
        response.status,
      );
    }

    try {
      return await response.json();
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new BynderClientError(
        'invalid-response',
        "Bynder's answer isn't JSON.",
      );
    }
  }

  /**
   * The assets with these IDs, archived ones too. An ID that Bynder no longer
   * has is missing from the answer. The list has no focus point and no
   * transformations URL: `getAsset` has them.
   */
  async getAssetsByIds(
    ids: readonly string[],
    signal?: AbortSignal,
  ): Promise<BynderMedia[]> {
    const unique = [...new Set(ids.map((id) => id.toUpperCase()))];
    const found: BynderMedia[] = [];

    for (let start = 0; start < unique.length; start += IDS_PER_REQUEST) {
      const chunk = unique.slice(start, start + IDS_PER_REQUEST);
      // biome-ignore lint/performance/noAwaitInLoops: one request at a time, to stay under Bynder's rate limit.
      const body = await this.request(
        '/media/',
        { ids: chunk.join(','), limit: String(IDS_PER_REQUEST) },
        signal,
      );
      found.push(...mediaList(body));
    }

    return found;
  }

  /** Everything Bynder says about one asset, or null when it has none */
  async getAsset(
    id: string,
    signal?: AbortSignal,
  ): Promise<BynderMedia | null> {
    try {
      const body = await this.request(
        `/media/${encodeURIComponent(id)}/`,
        {},
        signal,
      );
      return isMedia(body) ? body : null;
    } catch (error) {
      if (error instanceof BynderClientError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  /** `getAsset` for several assets, a few requests at a time, in order */
  async getAssets(
    ids: readonly string[],
    signal?: AbortSignal,
  ): Promise<Array<BynderMedia | null>> {
    const results: Array<BynderMedia | null> = [];

    for (let start = 0; start < ids.length; start += DETAIL_CONCURRENCY) {
      const chunk = ids.slice(start, start + DETAIL_CONCURRENCY);
      // biome-ignore lint/performance/noAwaitInLoops: a few requests at a time, to stay under Bynder's rate limit.
      const media = await Promise.all(
        chunk.map((id) => this.getAsset(id, signal)),
      );
      results.push(...media);
    }

    return results;
  }

  /** Proves the address and the token with the smallest request there is */
  async checkConnection(signal?: AbortSignal): Promise<void> {
    mediaList(await this.request('/media/', { limit: '1' }, signal));
  }
}
