import { ZipWriter } from '@zip.js/zip.js';
import type { ExportWorkspace } from './exportWorkspace';
import { startStreamedDownload } from './streamedDownload';

/** Firefox gives a site 10 GiB: this leaves room for the asset in progress. */
export const MAX_WORKSPACE_BYTES = 9e9;
const USABLE_SHARE = 0.85;

/**
 * The size of the assets above which an export is streamed. A smaller export
 * is better assembled in the workspace, because a failed one leaves no
 * unfinished file. The browser reports less than the usual limit on a small
 * disk; Chrome never reports its real one, which is higher.
 */
export const workspaceCapacity = async (): Promise<number> => {
  const { quota, usage = 0 } =
    (await globalThis.navigator?.storage?.estimate?.()) ?? {};
  return quota === undefined
    ? MAX_WORKSPACE_BYTES
    : Math.min(MAX_WORKSPACE_BYTES, (quota - usage) * USABLE_SHARE);
};

/** The file the browser is saving while the export writes it. */
export type ExportTransfer = {
  filename: string;
  writtenBytes: number;
  /** Null until the export knows its assets. */
  estimatedBytes: number | null;
};

/**
 * `progress` goes from 0 to 100. `transfer` is there once the browser saves
 * the file during the export.
 */
export type ExportProgress = (
  progress: number,
  message: string,
  transfer?: ExportTransfer,
) => void;

/** A streamed export that ended early, and may have left part of its file. */
export class UnfinishedDownloadError extends Error {
  constructor(
    filename: string,
    readonly cause: unknown,
  ) {
    super(
      `${cause instanceof Error ? cause.message : String(cause)} ${unfinishedFileNote(filename)}`,
    );
    this.name = 'UnfinishedDownloadError';
  }
}

const unfinishedFileNote = (filename: string) =>
  `If your downloads hold an unfinished ${filename}, delete it.`;

export type ZipOutput = {
  zip: ZipWriter<unknown>;
  /** The file's progress, or undefined when it downloads only at the end. */
  transfer: (estimatedBytes: number | null) => ExportTransfer | undefined;
  /** Hands the closed zip to the browser, unless it already has it. */
  deliver: () => Promise<void>;
  /** Ends an export that failed; resolves with the error to report. */
  fail: (error: unknown) => Promise<unknown>;
};

/**
 * Where an export writes its zip: a large one straight to the user's downloads
 * and a small one to the workspace, whose size the browser limits. A browser
 * that does not allow the first gets the second.
 */
export const openZipOutput = async (
  workspace: ExportWorkspace,
  filename: string,
  isLarge: boolean,
): Promise<ZipOutput> => {
  const download = isLarge ? await startStreamedDownload(filename) : null;
  if (!download) return workspaceZipOutput(workspace, filename);
  let writtenBytes = 0;
  const writer = download.writable.getWriter();
  const counted = new WritableStream<Uint8Array>({
    write: async (chunk) => {
      await writer.write(chunk);
      writtenBytes += chunk.byteLength;
    },
    close: () => writer.close(),
  });
  return {
    zip: new ZipWriter(counted),
    transfer: (estimatedBytes) => ({ filename, writtenBytes, estimatedBytes }),
    deliver: async () => undefined,
    fail: async (error) => {
      download.abort();
      await workspace.clear();
      return new UnfinishedDownloadError(filename, error);
    },
  };
};

/** A zip assembled in the workspace and downloaded once complete. */
const workspaceZipOutput = async (
  workspace: ExportWorkspace,
  filename: string,
): Promise<ZipOutput> => ({
  zip: await workspace.zip(filename),
  transfer: () => undefined,
  deliver: () => workspace.download(filename),
  fail: async (error) => {
    await workspace.clear();
    return error;
  },
});
