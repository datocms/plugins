import { ApiError, type Client } from '@datocms/cma-client-browser';
import {
  type FolderLine,
  isMd5,
  type JsonObject,
  type RecordLine,
  type Resource,
  streamingCopyUrl,
  type UploadLine,
} from './dump/format';
import {
  emptyValue,
  leavesDefaultEmpty,
  mapAttributes,
} from './plan/fields';
import { Ids, type ReplacedId } from './plan/ids';
import { firstVersion, type PlannedRecord } from './plan/plan';
import type { Model } from './schema/schema';
import {
  inDependencyOrder,
  inParallel,
  throwIfAborted,
} from './utils/concurrency';
import { ImportError } from './utils/errors';
import { contentCounts, recordModelIds } from './preflight';
import { metadataPayload, type Prepared } from './prepare';

const UPLOADS_AT_ONCE = 3;
const RECORDS_AT_ONCE = 6;
const DOWNLOAD_ATTEMPTS = 3;
const POSTER_ATTEMPTS = 40;
const POSTER_WAIT = 3000;

export type Step = 'folders' | 'assets' | 'records' | 'finishing';
export type Progress = { step: Step; done: number; total: number };

export type ImportResult = {
  records: number;
  uploads: number;
  folders: number;
  /** Every numeric ID that was replaced. */
  replacedIds: ReplacedId[];
  /** Videos imported from their streaming copy, by file name. */
  streamedVideos: string[];
  /** Videos whose poster frame could not be set, by file name. */
  withoutPoster: string[];
};

type Options = {
  onProgress?: (progress: Progress) => void;
  signal?: AbortSignal;
};

/** Counts finished items of one step and reports them. */
function counter(step: Step, total: number, { onProgress }: Options) {
  let done = 0;
  onProgress?.({ step, done, total });
  return () => onProgress?.({ step, done: ++done, total });
}

/** Parents before their children, siblings in their order. */
function parentsFirst(folders: FolderLine[]): FolderLine[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const depth = (folder: FolderLine): number => {
    const parent = folder.parent && byId.get(folder.parent.id);
    return parent ? depth(parent) + 1 : 0;
  };
  return [...folders].sort(
    (a, b) => depth(a) - depth(b) || a.position - b.position,
  );
}

/** The answer of a project that does not hand out original video files. */
const NO_ORIGINAL_VIDEOS = 422;

async function fetchFile(url: string | URL, signal?: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    throwIfAborted(signal);
    try {
      // biome-ignore lint/performance/noAwaitInLoops: A download is retried only after it failed.
      const response = await fetch(url, { signal });
      if (response.ok) return await response.blob();
      if (response.status === NO_ORIGINAL_VIDEOS) return null;
      throw new Error(`the source project answered ${response.status}`);
    } catch (error) {
      if (signal?.aborted || attempt === DOWNLOAD_ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
}

/**
 * An asset's original file from the source project: default image
 * optimizations and SVG sanitizing would otherwise change its bytes. Some
 * projects do not serve original videos; those come from their streaming
 * copy, which is another encoding of the same video.
 */
async function download(
  upload: UploadLine,
  signal?: AbortSignal,
): Promise<{ file: Blob; original: boolean }> {
  const url = new URL(upload.url);
  url.searchParams.set('skip-default-optimizations', 'true');
  url.searchParams.set('svg-sanitize', 'false');
  const original = await fetchFile(url, signal);
  if (original) return { file: original, original: true };
  const copy = streamingCopyUrl(upload);
  const streamed = copy && (await fetchFile(copy, signal));
  if (!streamed)
    throw new Error('the source project does not serve this file');
  return { file: streamed, original: false };
}

/**
 * The API's refusal of a poster frame for a video it has not processed. The
 * field it names has the locale in it where metadata goes by locale.
 */
function isVideoNotReady(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.errors.some(
      ({ attributes }) =>
        attributes.code === 'INVALID_FIELD' &&
        String(attributes.details?.field ?? '').endsWith('.poster_time'),
    )
  );
}

/**
 * Writes a prepared dump into an empty environment with the same schema:
 * asset folders, assets, then records in the order the plan gives, and last
 * what had to wait for every record to exist.
 */
export async function runImport(
  prepared: Prepared,
  client: Client,
  options: Options = {},
): Promise<ImportResult> {
  const { dump, schema, plan, folders, uploads } = prepared;
  const { signal } = options;
  const ids = new Ids();
  const visit = { record: ids.record, block: ids.record, upload: ids.upload };
  // The dump keeps records as the API returns them, so they go back the
  // same way, without the client reshaping them.
  const items = client.items as unknown as {
    rawCreate(body: { data: JsonObject }): Promise<unknown>;
    rawUpdate(id: string, body: { data: JsonObject }): Promise<unknown>;
  };

  const [site, foldersHere] = await Promise.all([
    client.site.find(),
    client.uploadCollections.list(),
  ]);
  // The API takes asset metadata only in the shape its project hands out.
  const metadataOf = (metadata: JsonObject) =>
    metadataPayload(
      metadata,
      site.meta.non_localized_focal_points !== false,
      schema.locales,
    );
  // A project duplicated with its schema only already has the source's asset
  // folders, under the same IDs, numeric ones included.
  const alreadyHere = new Set(foldersHere.map((folder) => folder.id));
  for (const folder of folders)
    if (alreadyHere.has(folder.id)) ids.keep('folder', folder.id);

  let tick = counter('folders', folders.length, options);
  for (const folder of parentsFirst(folders)) {
    throwIfAborted(signal);
    const parentId = folder.parent ? ids.folder(folder.parent.id) : null;
    const wanted = {
      label: folder.label,
      position: folder.position,
      parent: parentId
        ? { type: 'upload_collection' as const, id: parentId }
        : null,
    };
    try {
      if (!alreadyHere.has(folder.id))
        // biome-ignore lint/performance/noAwaitInLoops: Folders are created in order, parents first.
        await client.uploadCollections.create({
          id: ids.folder(folder.id),
          ...wanted,
        });
      else {
        // Moving a folder moves its siblings, so each is read when its turn comes.
        const now = await client.uploadCollections.find(folder.id);
        if (
          now.label !== folder.label ||
          now.position !== folder.position ||
          (now.parent?.id ?? null) !== parentId
        )
          await client.uploadCollections.update(folder.id, wanted);
      }
    } catch (error) {
      throw new ImportError(
        `The asset folder “${folder.label}” could not be created`,
        error,
      );
    }
    tick();
  }

  const streamedVideos: string[] = [];
  const posters: UploadLine[] = [];
  tick = counter('assets', uploads.length, options);
  await inParallel(
    uploads,
    UPLOADS_AT_ONCE,
    async (upload) => {
      try {
        const inDump = await dump.asset(upload.id);
        const { file, original } = inDump
          ? // A video's file in a dump can be its streaming copy.
            { file: inDump, original: !upload.mux_playback_id }
          : await download(upload, signal);
        // A poster frame is refused until the video has been processed.
        const metadata = upload.default_field_metadata;
        const hasPoster = metadata.poster_time != null;
        const created = await client.uploads.createFromFileOrBlob({
          fileOrBlob: file,
          filename: upload.filename,
          id: ids.upload(upload.id),
          author: upload.author,
          copyright: upload.copyright,
          notes: upload.notes,
          tags: upload.tags,
          default_field_metadata: metadataOf(
            hasPoster ? { ...metadata, poster_time: null } : metadata,
          ) as never,
          upload_collection: upload.upload_collection
            ? {
                type: 'upload_collection',
                id: ids.folder(upload.upload_collection.id),
              }
            : null,
        });
        const isSameFile =
          isMd5(created.md5) && isMd5(upload.md5)
            ? created.md5.toLowerCase() === upload.md5.toLowerCase()
            : created.size === upload.size;
        if (original && !isSameFile)
          throw new Error('the uploaded file differs from the original');
        if (!original && !inDump) streamedVideos.push(upload.filename);
        if (hasPoster) posters.push(upload);
      } catch (error) {
        throwIfAborted(signal);
        throw new ImportError(
          `The asset ${upload.filename} (${upload.id}) could not be imported`,
          error,
        );
      }
      tick();
    },
    signal,
  );

  const read = async (record: PlannedRecord): Promise<RecordLine> => {
    const [part, start, end] = record.where;
    return JSON.parse(await prepared.recordParts[part].slice(start, end).text());
  };
  const modelOf = (record: PlannedRecord): Model => {
    const model = schema.models.get(record.modelId);
    if (!model) throw new Error(`No model ${record.modelId}`);
    return model;
  };
  const isPublished = (record: PlannedRecord, model: Model) =>
    model.draftMode && record.status !== 'draft';
  const data = (record: PlannedRecord, rest: JsonObject): { data: JsonObject } => ({
    data: { type: 'item', id: ids.record(record.id), ...rest },
  });
  const attributesOf = (model: Model, version: Resource) =>
    mapAttributes(schema, model, version.attributes, visit);
  /**
   * Updates a record. An update that adds blocks fills their empty fields
   * with the default values, so those are emptied by sending it once more.
   */
  const update = async (
    record: PlannedRecord,
    model: Model,
    attributes: JsonObject,
  ) => {
    const id = ids.record(record.id);
    const body = data(record, { attributes });
    await items.rawUpdate(id, body);
    if (leavesDefaultEmpty(schema, model, attributes, 'blocks'))
      await items.rawUpdate(id, body);
  };
  const failed = (record: PlannedRecord, what: string, error: unknown) => {
    throwIfAborted(signal);
    return new ImportError(
      `The record ${record.id} of the model “${modelOf(record).apiKey}” could not be ${what}`,
      error,
    );
  };

  tick = counter('records', plan.records.length, options);
  await inDependencyOrder(
    plan.records,
    RECORDS_AT_ONCE,
    async (record) => {
      const model = modelOf(record);
      const line = await read(record);
      const first = firstVersion(line);
      const attributes = attributesOf(model, first);
      for (const field of model.fields)
        if (record.deferred.includes(field.apiKey))
          attributes[field.apiKey] = emptyValue(
            field,
            attributes[field.apiKey],
          );
      // The API fills empty fields with their default value on creation.
      const emptied = leavesDefaultEmpty(schema, model, attributes)
        ? { ...attributes }
        : null;
      if (model.tree)
        attributes.parent_id = record.parentId && ids.record(record.parentId);
      if (record.position !== null) attributes.position = record.position;
      const meta = line.current.meta ?? {};
      try {
        await items.rawCreate(
          data(record, {
            attributes,
            relationships: {
              item_type: { data: { type: 'item_type', id: model.id } },
            },
            meta: {
              created_at: meta.created_at,
              ...(meta.first_published_at
                ? { first_published_at: meta.first_published_at }
                : {}),
            },
          }),
        );
        if (emptied)
          await items.rawUpdate(
            ids.record(record.id),
            data(record, { attributes: emptied }),
          );
      } catch (error) {
        throw failed(record, 'created', error);
      }
      if (isPublished(record, model))
        try {
          await client.items.publish(ids.record(record.id));
        } catch (error) {
          throw failed(record, 'published', error);
        }
      tick();
    },
    signal,
  );

  // What needed every record to exist: links that pointed forward in a loop,
  // changes made after the last publication, and workflow stages.
  const stageOf = (record: PlannedRecord) => {
    const workflow = schema.workflows.get(modelOf(record).workflowId ?? '');
    return workflow && record.stage && record.stage !== workflow.initialStage
      ? record.stage
      : null;
  };
  const unfinished = plan.records.filter(
    (record) =>
      record.deferred.length > 0 ||
      record.status === 'updated' ||
      stageOf(record),
  );
  tick = counter('finishing', unfinished.length + posters.length, options);
  await inParallel(
    unfinished,
    RECORDS_AT_ONCE,
    async (record) => {
      const model = modelOf(record);
      const line = await read(record);
      const id = ids.record(record.id);
      try {
        if (record.deferred.length > 0) {
          const all = attributesOf(model, firstVersion(line));
          const attributes = Object.fromEntries(
            record.deferred.map((apiKey) => [apiKey, all[apiKey]]),
          );
          await update(record, model, attributes);
          if (isPublished(record, model)) await client.items.publish(id);
        }
        if (record.status === 'updated')
          await update(record, model, attributesOf(model, line.current));
        const stage = stageOf(record);
        if (stage) await items.rawUpdate(id, data(record, { meta: { stage } }));
      } catch (error) {
        throw failed(record, 'completed', error);
      }
      tick();
    },
    signal,
  );

  const withoutPoster: string[] = [];
  // A project whose plan has no video processing never has a video ready:
  // once one has been waited for in vain, the others get a single try.
  let noProcessing = false;
  await inParallel(
    posters,
    UPLOADS_AT_ONCE,
    async (upload) => {
      for (let attempt = 1; ; attempt++) {
        throwIfAborted(signal);
        try {
          // biome-ignore lint/performance/noAwaitInLoops: Each try waits for the video to be processed.
          await client.uploads.update(ids.upload(upload.id), {
            default_field_metadata: metadataOf(
              upload.default_field_metadata,
            ) as never,
          });
          break;
        } catch (error) {
          throwIfAborted(signal);
          if (!isVideoNotReady(error))
            throw new ImportError(
              `The poster frame of ${upload.filename} (${upload.id}) could not be set`,
              error,
            );
          if (noProcessing || attempt === POSTER_ATTEMPTS) {
            noProcessing = true;
            withoutPoster.push(upload.filename);
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, POSTER_WAIT));
        }
      }
      tick();
    },
    signal,
  );

  const found = await contentCounts(client, recordModelIds(schema));
  if (
    found.records !== plan.records.length ||
    found.uploads !== uploads.length ||
    found.folderIds.length !== folders.length
  )
    throw new Error(
      `The import ended, but this environment has ${found.records} records, ${found.uploads} assets and ${found.folderIds.length} asset folders, and the dump has ${plan.records.length}, ${uploads.length} and ${folders.length}.`,
    );
  return {
    records: found.records,
    uploads: found.uploads,
    folders: found.folderIds.length,
    replacedIds: ids.list(),
    streamedVideos,
    withoutPoster,
  };
}
