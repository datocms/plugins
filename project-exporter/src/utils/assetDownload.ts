import { createMD5 } from 'hash-wasm';
import { streamingCopyUrl } from '../import/dump/format';
import { throwIfAborted } from './exportRuntime';
import type { ExportWorkspace } from './exportWorkspace';

export const ASSET_REQUEST_IDLE_TIMEOUT_MS = 60_000;
export const ASSET_DOWNLOAD_MAX_ATTEMPTS = 4;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const RETRY_BASE_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 60_000;
/** The answer of a project that does not hand out original video files. */
const NO_ORIGINAL_VIDEOS = 422;

export class AssetDownloadError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
    readonly retryAfterMs?: number,
    /** The HTTP status that refused the download, if one did. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AssetDownloadError';
  }
}

export type AssetDownloadOptions = {
  signal?: AbortSignal;
  /** The size the upload's metadata gives, checked when positive. */
  expectedBytes?: number | null;
  /** The upload's MD5, checked when present. */
  md5?: string | null;
  onRetry?: (attempt: number) => void;
  /** The bytes of the file received so far; a retry starts over. */
  onBytes?: (receivedBytes: number) => void;
};

/**
 * The URL of an asset's original file: default image optimizations and SVG
 * sanitizing would otherwise change its bytes.
 */
export function originalFileUrl(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set('skip-default-optimizations', 'true');
  parsed.searchParams.set('svg-sanitize', 'false');
  return parsed.toString();
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

function waitForRetry(delayMs: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new DOMException('Export cancelled.', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function writeAssetBody(
  response: Response,
  target: WritableStream<Uint8Array>,
  resetIdleTimeout: () => void,
  options: AssetDownloadOptions,
): Promise<void> {
  if (!response.body) {
    throw new AssetDownloadError(
      'This browser cannot stream asset downloads; use a browser with Fetch response streaming support',
    );
  }
  const hash = options.md5 ? (await createMD5()).init() : undefined;
  const reader = response.body.getReader();
  const writer = target.getWriter();
  let receivedBytes = 0;
  try {
    while (true) {
      throwIfAborted(options.signal);
      resetIdleTimeout();
      // biome-ignore lint/performance/noAwaitInLoops: Each chunk goes to disk before the next is read.
      const { done, value } = await reader.read();
      if (done) break;
      receivedBytes += value.byteLength;
      hash?.update(value);
      await writer.write(value);
      options.onBytes?.(receivedBytes);
    }
    throwIfAborted(options.signal);
    if (
      options.expectedBytes &&
      options.expectedBytes > 0 &&
      receivedBytes !== options.expectedBytes
    ) {
      throw new AssetDownloadError(
        `Asset size does not match its metadata (${receivedBytes} bytes received; ${options.expectedBytes} expected)`,
        true,
      );
    }
    if (hash && hash.digest('hex') !== options.md5?.toLowerCase()) {
      throw new AssetDownloadError(
        'Asset content does not match its MD5 checksum',
      );
    }
    await writer.close();
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    await writer.abort(error).catch(() => undefined);
    throw error;
  }
}

async function downloadAttempt(
  url: string,
  target: WritableStream<Uint8Array>,
  options: AssetDownloadOptions,
): Promise<void> {
  const { signal } = options;
  throwIfAborted(signal);
  const controller = new AbortController();
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const onAbort = () => controller.abort();
  const resetIdleTimeout = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ASSET_REQUEST_IDLE_TIMEOUT_MS);
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  resetIdleTimeout();

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new AssetDownloadError(
        `HTTP ${response.status} while downloading asset`,
        RETRYABLE_STATUSES.has(response.status),
        retryAfterMs(response.headers.get('Retry-After')),
        response.status,
      );
    }
    await writeAssetBody(response, target, resetIdleTimeout, options);
  } catch (error) {
    await target.abort(error).catch(() => undefined);
    throwIfAborted(signal);
    if (timedOut) {
      throw new AssetDownloadError(
        `Asset download stalled for ${ASSET_REQUEST_IDLE_TIMEOUT_MS / 1000} seconds`,
        true,
      );
    }
    throw error;
  } finally {
    clearTimeout(idleTimer);
    signal?.removeEventListener('abort', onAbort);
    controller.abort();
  }
}

function isRetryable(error: unknown): boolean {
  return error instanceof AssetDownloadError
    ? error.retryable
    : error instanceof TypeError;
}

function retryDelay(error: unknown, attempt: number): number {
  const requestedDelay =
    error instanceof AssetDownloadError ? error.retryAfterMs : undefined;
  return Math.min(
    MAX_RETRY_DELAY_MS,
    Math.max(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1), requestedDelay ?? 0),
  );
}

/**
 * Downloads an asset into the workspace file `name`, on disk rather than in
 * memory, and resolves with the complete, checked file. Transient failures
 * start the file over, up to `ASSET_DOWNLOAD_MAX_ATTEMPTS` times.
 */
export async function downloadAssetFile(
  url: string,
  workspace: ExportWorkspace,
  name: string,
  options: AssetDownloadOptions = {},
): Promise<File> {
  for (let attempt = 1; attempt <= ASSET_DOWNLOAD_MAX_ATTEMPTS; attempt++) {
    try {
      // biome-ignore lint/performance/noAwaitInLoops: Retry GET attempts sequentially after discarding incomplete bodies.
      await downloadAttempt(url, await workspace.writable(name), options);
      return await workspace.file(name);
    } catch (error) {
      throwIfAborted(options.signal);
      if (!isRetryable(error) || attempt === ASSET_DOWNLOAD_MAX_ATTEMPTS)
        throw error;
      options.onRetry?.(attempt + 1);
      // Respect backoff before starting the next safe GET attempt.
      await waitForRetry(retryDelay(error, attempt), options.signal);
    }
  }
  throw new AssetDownloadError('Asset download exhausted its retry attempts');
}

/** What downloading an upload's file needs of the upload. */
export type AssetSource = {
  url: string;
  filename: string;
  size: number | null;
  md5: string | null;
  mux_playback_id: string | null;
  mux_mp4_highest_res: string | null;
};

/**
 * Downloads an asset's original file into the workspace file `name`, checked
 * against its size and MD5. A project that blocks the URLs of original videos
 * refuses those: the video's streaming copy is downloaded instead. It is
 * another encoding of the same video, so it has neither the size nor the MD5
 * of the upload, and they are not compared.
 */
export async function downloadAsset(
  asset: AssetSource,
  workspace: ExportWorkspace,
  name: string,
  signal?: AbortSignal,
  onBytes?: (receivedBytes: number) => void,
): Promise<{ file: File; streamingCopy: boolean }> {
  try {
    const file = await downloadAssetFile(
      originalFileUrl(asset.url),
      workspace,
      name,
      { signal, expectedBytes: asset.size, md5: asset.md5, onBytes },
    );
    return { file, streamingCopy: false };
  } catch (error) {
    if (
      !(error instanceof AssetDownloadError) ||
      error.status !== NO_ORIGINAL_VIDEOS
    )
      throw error;
  }
  const blocked = `The project blocks the original file of the video ${asset.filename}`;
  const unblock =
    'Turn off “Block serving URLs for raw video assets” in the project’s Asset CDN settings to export the original';
  const copy = streamingCopyUrl(asset);
  if (!copy)
    throw new AssetDownloadError(
      `${blocked}, and the video has no streaming copy to export instead. ${unblock}`,
    );
  try {
    const file = await downloadAssetFile(copy, workspace, name, {
      signal,
      onBytes,
    });
    return { file, streamingCopy: true };
  } catch (error) {
    throwIfAborted(signal);
    throw new AssetDownloadError(
      `${blocked}, and its streaming copy could not be downloaded (${error instanceof Error ? error.message : String(error)}). ${unblock}`,
    );
  }
}

/** What the final notice says about videos exported as their streaming copy. */
export function streamingCopiesNote(count: number): string {
  if (!count) return '';
  return ` ${count === 1 ? '1 video was exported as its' : `${count} videos were exported as their`} streaming copy, because the project blocks original video files.`;
}

/** The total size of `assets`, from their metadata. */
export function totalAssetBytes(assets: { size: number | null }[]): number {
  return assets.reduce((sum, asset) => sum + (asset.size ?? 0), 0);
}
