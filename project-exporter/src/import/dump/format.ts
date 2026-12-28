// The project dump Project Exporter writes: a zip with `manifest.json`,
// `schema.json`, JSON lines of records, uploads and upload folders, and
// optionally every asset's file under `assets/<uploadId>/<filename>`.

export const DUMP_FORMAT = 'datocms-project-dump';
export const DUMP_VERSION = 1;

export type JsonObject = Record<string, unknown>;

/** A JSON:API resource, as the CMA returns it. */
export type Resource = {
  id: string;
  type: string;
  attributes: JsonObject;
  relationships?: Record<string, { data: unknown }>;
  meta?: JsonObject;
};

export type DumpManifest = {
  format: string;
  version: number;
  createdAt: string;
  site: { id: string; environment: string; primary: boolean };
  locales: string[];
  includesAssets: boolean;
  counts: { records: number; uploads: number; uploadCollections: number };
};

/** `schema.json`: the site with its models and fields, and the workflows. */
export type RawSchema = {
  site: { data: Resource; included?: Resource[] };
  workflows: { id: string; stages: { id: string; initial?: boolean }[] }[];
};

/**
 * Whether an upload's `md5` is the checksum of its file. The API hands out the
 * storage's ETag, which for a multipart upload is not an MD5 and ends in the
 * number of parts (`b7114ee29dbbff4ee51bdb246d26c008-1`).
 */
export const isMd5 = (value: string | null | undefined): value is string =>
  /^[\da-f]{32}$/i.test(value ?? '');

/** One line of `records/*.jsonl`. */
export type RecordLine = {
  id: string;
  current: Resource;
  published: Resource | null;
};

/** One line of `uploads/*.jsonl`. */
export type UploadLine = {
  id: string;
  filename: string;
  url: string;
  /** Not always an MD5, see `isMd5`. */
  md5: string | null;
  size: number;
  author: string | null;
  copyright: string | null;
  notes: string | null;
  tags: string[];
  default_field_metadata: JsonObject;
  upload_collection: { id: string } | null;
  /** Set on videos: where their streaming copy is, and its best MP4. */
  mux_playback_id: string | null;
  mux_mp4_highest_res: string | null;
};

/** Where a video's streaming copy can be downloaded as one file, if any. */
export function streamingCopyUrl(
  upload: Pick<UploadLine, 'mux_playback_id' | 'mux_mp4_highest_res'>,
): string | null {
  return upload.mux_playback_id && upload.mux_mp4_highest_res
    ? `https://stream.mux.com/${upload.mux_playback_id}/${upload.mux_mp4_highest_res}.mp4`
    : null;
}

/** One line of `upload-collections/*.jsonl`. */
export type FolderLine = {
  id: string;
  label: string;
  position: number;
  parent: { id: string } | null;
};

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The ID a resource's relationship points to, or null. */
export function relationshipId(
  resource: Resource,
  name: string,
): string | null {
  const data = resource.relationships?.[name]?.data;
  return isObject(data) && typeof data.id === 'string' ? data.id : null;
}
