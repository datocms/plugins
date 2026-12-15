/**
 * Finds the records that contain a block.
 *
 * @module utils/records
 */

import type {
  BlockAnalysis,
  BlockUsage,
  CMAClient,
  Conversion,
  RecordIssue,
} from '../types';
import {
  blockIdsIn,
  containsBlock,
  groupBlocks,
  isSameContent,
  type Values,
} from './content';
import { loadBlockUsage } from './usage';

/** The API returns at most 30 records per page with `nested: true` */
export const NESTED_PAGE_SIZE = 30;

const PAGE_SIZE = 200;
const CONCURRENT_PAGES = 4;

/** The titles are for the list of issues, and a screen fits only so many */
const MAX_TITLES = NESTED_PAGE_SIZE;

type Version = 'current' | 'published';

type Meta = {
  status: 'draft' | 'updated' | 'published' | null;
  current_version: string;
  is_current_version_valid: boolean | null;
};

/** A record, as the API returns it with `nested: true` */
export type NestedRecord = Values & {
  id: string;
  item_type: { id: string };
  meta: Meta;
};

export type AffectedRecord = {
  id: string;
  modelId: string;
  status: Meta['status'];
  version: string;
  /** It's published, and its draft has nothing more than its live version */
  live: boolean;
};

export type Scan = {
  records: AffectedRecord[];
  issues: RecordIssue[];
  hiddenBlocksCount: number;
};

export function chunk<T>(items: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

export async function fetchNested(
  client: CMAClient,
  ids: string[],
  version: Version = 'current',
): Promise<NestedRecord[]> {
  if (ids.length === 0) return [];
  const records = await client.items.list({
    filter: { ids: ids.join(',') },
    nested: true,
    version,
    page: { limit: NESTED_PAGE_SIZE },
  });
  return records as unknown as NestedRecord[];
}

/**
 * Lists the records of a model, or the blocks of a block model. The blocks
 * inside come as IDs, so the pages are small. The order doesn't change when
 * someone edits a record in the meantime
 */
function listAll(client: CMAClient, itemTypeId: string, version: Version) {
  return client.items.listPagedIterator(
    { filter: { type: itemTypeId }, version, order_by: 'id_ASC' },
    { perPage: PAGE_SIZE, concurrency: CONCURRENT_PAGES },
  );
}

async function listIds(
  client: CMAClient,
  itemTypeId: string,
  version: Version,
): Promise<Set<string>> {
  const ids = new Set<string>();
  for await (const { id } of listAll(client, itemTypeId, version)) ids.add(id);
  return ids;
}

type RecordInfo = { modelId: string; meta: Meta };

/**
 * Finds every record that contains the block.
 *
 * It starts from the list of all the blocks in the project and follows each
 * one up to its record. So it knows when a block is out of reach, and it never
 * has to download the full content of the records.
 */
export async function scanRecords(
  client: CMAClient,
  usage: BlockUsage,
  conversion: Conversion | null,
  onProgress: (readCount: number) => void = () => {},
): Promise<Scan> {
  const [blockIds, liveBlockIds] = await Promise.all([
    listIds(client, usage.block.id, 'current'),
    listIds(client, usage.block.id, 'published'),
  ]);
  if (blockIds.size === 0 && liveBlockIds.size === 0) {
    return { records: [], issues: [], hiddenBlocksCount: 0 };
  }

  const { parents, infos } = await readParents(client, usage, onProgress);
  const affected = new Set<string>();
  let hiddenBlocksCount = 0;
  for (const blockId of blockIds) {
    const recordId = topParent(parents, blockId);
    if (infos.has(recordId)) affected.add(recordId);
    else hiddenBlocksCount += 1;
  }

  // The blocks that only a live version has: the draft no longer has them
  const onlyLive = [...liveBlockIds].filter((id) => !blockIds.has(id));
  const updated = [...infos]
    .filter(([, { meta }]) => meta.status === 'updated')
    .map(([id]) => id)
    .filter((id) => affected.has(id) || onlyLive.length > 0);
  const { unchanged, changed, foundBlocks } = await compareWithLive(
    client,
    usage,
    conversion,
    updated,
  );
  hiddenBlocksCount += onlyLive.filter((id) => !foundBlocks.has(id)).length;

  const issues = [...infos].flatMap(([id, info]): RecordIssue[] => {
    const issue = { recordId: id, modelId: info.modelId, title: '' };
    if (affected.has(id) && !canBeSaved(usage, info)) {
      const reason = 'Has validation errors';
      return [{ ...issue, reason, onlyOnReplace: false }];
    }
    return changed.has(id)
      ? [{ ...issue, reason: 'Has unpublished changes', onlyOnReplace: true }]
      : [];
  });

  return {
    records: [...infos]
      .filter(([id]) => affected.has(id))
      .map(([id, { modelId, meta }]) => ({
        id,
        modelId,
        status: meta.status,
        version: meta.current_version,
        live: meta.status === 'published' || unchanged.has(id),
      })),
    issues: await withTitles(client, usage, issues),
    hiddenBlocksCount,
  };
}

/** Reads which block is inside which block or record, and all the records */
async function readParents(
  client: CMAClient,
  usage: BlockUsage,
  onProgress: (readCount: number) => void,
) {
  const parents = new Map<string, string>();
  const infos = new Map<string, RecordInfo>();
  let readCount = 0;

  for (const [itemTypeId, fields] of usage.fields) {
    const isBlock = usage.itemTypes.get(itemTypeId)?.modular_block;
    for await (const item of listAll(client, itemTypeId, 'current')) {
      const values = item as Values;
      const children = fields.flatMap((field) =>
        blockIdsIn(field, values[field.apiKey]),
      );
      for (const childId of children) parents.set(childId, item.id);
      if (!isBlock) {
        infos.set(item.id, { modelId: itemTypeId, meta: item.meta });
      }
      readCount += 1;
      if (readCount % PAGE_SIZE === 0) onProgress(readCount);
    }
  }
  return { parents, infos };
}

function topParent(parents: Map<string, string>, blockId: string): string {
  let id = blockId;
  for (let up = parents.get(id); up !== undefined; up = parents.get(id)) {
    id = up;
  }
  return id;
}

/** The API refuses to save a record that isn't valid, but for some drafts */
function canBeSaved(usage: BlockUsage, { modelId, meta }: RecordInfo): boolean {
  return (
    meta.is_current_version_valid !== false ||
    (meta.status === 'draft' &&
      usage.itemTypes.get(modelId)?.draft_saving_active === true)
  );
}

/**
 * Among the records with a draft newer than their live version, tells which
 * ones really have different content: saving a record without changes, or
 * adding the links, makes a new draft too.
 */
async function compareWithLive(
  client: CMAClient,
  usage: BlockUsage,
  conversion: Conversion | null,
  ids: string[],
) {
  const unchanged = new Set<string>();
  const changed = new Set<string>();
  const foundBlocks = new Set<string>();

  for (const batch of chunk(ids, NESTED_PAGE_SIZE)) {
    const [drafts, lives] = await Promise.all([
      fetchNested(client, batch, 'current'),
      fetchNested(client, batch, 'published'),
    ]);
    for (const live of lives) {
      const draft = drafts.find(({ id }) => id === live.id);
      const modelId = live.item_type.id;
      const isAffected = [draft, live].some(
        (version) => version && containsBlock(usage, version, modelId),
      );
      if (!draft || !isAffected) continue;

      const groups = await Promise.all(
        [draft, live].map((version) =>
          groupBlocks(usage, conversion?.model.id ?? '', version, modelId),
        ),
      );
      for (const { block } of groups[1].flatMap(({ copies }) => copies)) {
        foundBlocks.add(block.id);
      }
      const links = new Set(groups.flat().map(({ recordId }) => recordId));
      const same = isSameContent(conversion, links, draft, live);
      (same ? unchanged : changed).add(live.id);
    }
  }
  return { unchanged, changed, foundBlocks };
}

/** Adds the title of the records to the first issues, the ones on screen */
export async function withTitles(
  client: CMAClient,
  usage: BlockUsage,
  issues: RecordIssue[],
): Promise<RecordIssue[]> {
  const shown = issues.slice(0, MAX_TITLES);
  if (shown.length === 0) return issues;

  const titleKeys = new Map<string, string | undefined>();
  for (const modelId of new Set(shown.map((issue) => issue.modelId))) {
    const titleId = usage.itemTypes.get(modelId)?.title_field?.id;
    const fields = titleId ? await client.fields.list(modelId) : [];
    titleKeys.set(modelId, fields.find(({ id }) => id === titleId)?.api_key);
  }

  const records = (await client.items.list({
    filter: { ids: shown.map(({ recordId }) => recordId).join(',') },
    version: 'current',
    page: { limit: MAX_TITLES },
  })) as Array<Values & { id: string }>;

  return issues.map((issue) => {
    const record = records.find(({ id }) => id === issue.recordId);
    const value = record?.[titleKeys.get(issue.modelId) ?? ''];
    const title =
      value && typeof value === 'object'
        ? Object.values(value).find(
            (inLocale) => typeof inLocale === 'string' && inLocale,
          )
        : value;
    return typeof title === 'string' && title ? { ...issue, title } : issue;
  });
}

/** Looks at where a block is used, without changing anything */
export async function analyzeBlock(
  client: CMAClient,
  blockId: string,
  onProgress: (readCount: number) => void,
): Promise<BlockAnalysis> {
  const usage = await loadBlockUsage(client, blockId);
  const { records, issues, hiddenBlocksCount } = await scanRecords(
    client,
    usage,
    null,
    onProgress,
  );
  return { usage, recordsCount: records.length, issues, hiddenBlocksCount };
}
