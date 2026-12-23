import {
  type FolderLine,
  isObject,
  type JsonObject,
  type RecordLine,
  type UploadLine,
} from './dump/format';
import { Dump, jsonLines, readAll } from './dump/reader';
import { isLegacyId } from './plan/ids';
import { type Plan, Planner } from './plan/plan';
import { parseSchema, type Schema, schemaFingerprint } from './schema/schema';

export type DumpProblem = { message: string; examples: string[] };

/** A dump read and planned, ready to be checked against a project. */
export type Prepared = {
  dump: Dump;
  schema: Schema;
  fingerprint: string;
  folders: FolderLine[];
  uploads: UploadLine[];
  /** The unzipped record lines; each planned record points into them. */
  recordParts: Blob[];
  plan: Plan;
  /** What in the dump itself rules an import out. */
  problems: DumpProblem[];
  /** Records, blocks, assets and folders whose numeric ID has to change. */
  legacyIds: number;
};

const METADATA_KEYS = ['alt', 'title', 'custom_data', 'focal_point', 'poster_time'];

/**
 * An asset's default metadata the way the importer keeps it: the alt text,
 * the title and the custom data by locale, one focal point and one poster
 * time. Projects without the "non-localized focal points" update hand it
 * out by locale, the focal point and poster time repeated in each.
 */
export function defaultMetadata(value: unknown): JsonObject {
  if (!isObject(value)) return {};
  const entries = Object.entries(value);
  if (entries.every(([key]) => METADATA_KEYS.includes(key))) return value;
  const byLocale = (key: string) =>
    Object.fromEntries(
      entries
        .filter(([, data]) => isObject(data) && data[key] != null)
        .map(([locale, data]) => [locale, (data as JsonObject)[key]]),
    );
  const first = (key: string) => Object.values(byLocale(key))[0] ?? null;
  return {
    alt: byLocale('alt'),
    title: byLocale('title'),
    custom_data: byLocale('custom_data'),
    focal_point: first('focal_point'),
    poster_time: first('poster_time'),
  };
}

/**
 * The default metadata as the destination accepts it. The API takes only
 * the shape its project hands out: by field, or by locale when the project
 * lacks the "non-localized focal points" update.
 */
export function metadataPayload(
  metadata: JsonObject,
  byField: boolean,
  locales: string[],
): JsonObject {
  if (byField) return metadata;
  const of = (key: string): JsonObject => {
    const value = metadata[key];
    return isObject(value) ? value : {};
  };
  return Object.fromEntries(
    locales.map((locale) => [
      locale,
      {
        alt: of('alt')[locale] ?? null,
        title: of('title')[locale] ?? null,
        custom_data: of('custom_data')[locale] ?? {},
        focal_point: metadata.focal_point ?? null,
        poster_time: metadata.poster_time ?? null,
      },
    ]),
  );
}

/** Only what the import uses: an upload line carries much more. */
function slim(upload: UploadLine): UploadLine {
  return {
    id: upload.id,
    filename: upload.filename,
    url: upload.url,
    md5: upload.md5,
    size: upload.size,
    author: upload.author ?? null,
    copyright: upload.copyright ?? null,
    notes: upload.notes ?? null,
    tags: upload.tags ?? [],
    default_field_metadata: defaultMetadata(upload.default_field_metadata),
    upload_collection: upload.upload_collection
      ? { id: upload.upload_collection.id }
      : null,
    mux_playback_id: upload.mux_playback_id ?? null,
    mux_mp4_highest_res: upload.mux_mp4_highest_res ?? null,
  };
}

function countProblem(what: string, listed: number, found: number) {
  return listed === found
    ? []
    : [
        {
          message: `The dump lists ${listed} ${what} and contains ${found}. It may be incomplete: export it again.`,
          examples: [],
        },
      ];
}

/** Opens a dump and reads all of it but the asset files. */
export async function prepare(
  file: Blob,
  onProgress?: (records: number, total: number) => void,
): Promise<Prepared> {
  const dump = await Dump.open(file);
  const schema = parseSchema(dump.schema);
  const folders = await readAll<FolderLine>(dump, 'upload-collections');
  const uploads = (await readAll<UploadLine>(dump, 'uploads')).map(slim);

  const planner = new Planner(schema, new Set(uploads.map((u) => u.id)));
  const recordParts = await dump.parts('records');
  const total = dump.manifest.counts.records;
  let records = 0;
  for (const [index, part] of recordParts.entries())
    for await (const line of jsonLines<RecordLine>(part)) {
      planner.add(line.value, [index, line.start, line.end]);
      if (++records % 500 === 0) onProgress?.(records, total);
    }
  const plan = planner.finish();

  const folderIds = new Set(folders.map((folder) => folder.id));
  const orphans = [
    ...folders.filter((f) => f.parent && !folderIds.has(f.parent.id)),
    ...uploads.filter(
      (u) => u.upload_collection && !folderIds.has(u.upload_collection.id),
    ),
  ].map((entry) => entry.id);
  const { counts } = dump.manifest;
  const problems: DumpProblem[] = [
    ...countProblem('records', counts.records, records),
    ...countProblem('assets', counts.uploads, uploads.length),
    ...countProblem('asset folders', counts.uploadCollections, folders.length),
    ...(orphans.length
      ? [
          {
            message: `${orphans.length} assets or folders sit in a folder the dump does not contain.`,
            examples: orphans.slice(0, 5),
          },
        ]
      : []),
    ...plan.problems,
  ];

  return {
    dump,
    schema,
    fingerprint: await schemaFingerprint(schema),
    folders,
    uploads,
    recordParts,
    plan,
    problems,
    legacyIds:
      plan.counts.legacyIds +
      [...uploads, ...folders].filter((entry) => isLegacyId(entry.id)).length,
  };
}
