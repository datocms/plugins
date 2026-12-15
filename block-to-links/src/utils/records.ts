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
  ProgressCallback,
  RecordIssue,
  ShareCallback,
} from '../types';
import {
  blockIdsIn,
  containsBlock,
  groupBlocks,
  isSameContent,
  type Values,
} from './content';
import { inParallel } from './parallel';
import { loadBlockUsage } from './usage';

/** The API returns at most 30 records per page with `nested: true` */
export const NESTED_PAGE_SIZE = 30;

const PAGE_SIZE = 200;
const CONCURRENT_PAGES = 4;

/**
 * The share of a scan that's done once the blocks are read, and once their
 * parents are read. The rest goes into comparing drafts and live versions
 */
const BLOCKS_SHARE = 0.2;
const PARENTS_SHARE = 0.85;

/** The share of reading some lists that goes into the first page of each */
const FIRST_PAGES_SHARE = 0.3;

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

/** Reports the share of a step as a part of the whole bar */
export function stepProgress(
  onProgress: ProgressCallback,
  step: string,
  from: number,
  to: number,
): ShareCallback {
  return (share, modelName) =>
    onProgress({
      step,
      details: modelName && `In “${modelName}”`,
      percentage: from + share * (to - from),
    });
}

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

/** A record or a block as a list returns it: the blocks inside come as IDs */
type ListedItem = { id: string; attributes: Values; meta: Meta };

/** The records of a model, or the blocks of a block model */
type ItemList = {
  itemTypeId: string;
  version: Version;
  collect: (item: ListedItem) => void;
};

type Page = { list: ItemList; offset: number };

/**
 * Reads a page of a list. The order doesn't change when someone edits a record
 * in the meantime.
 *
 * @returns How many items the whole list has
 */
async function readPage(
  client: CMAClient,
  { list, offset }: Page,
): Promise<number> {
  const { data, meta } = await client.items.rawList({
    filter: { type: list.itemTypeId },
    version: list.version,
    order_by: 'id_ASC',
    page: { limit: PAGE_SIZE, offset },
  });
  for (const item of data) list.collect(item as unknown as ListedItem);
  return meta.total_count;
}

/**
 * Reads some lists to their end. The first page of each one comes before the
 * others, and tells how many there are: so it's clear early how much is left.
 */
async function readLists(
  client: CMAClient,
  lists: ItemList[],
  onRead: (share: number, list: ItemList) => void,
): Promise<void> {
  const totals = new Map<ItemList, number>();
  await inParallel(lists, CONCURRENT_PAGES, async (list) => {
    totals.set(list, await readPage(client, { list, offset: 0 }));
    onRead((totals.size / lists.length) * FIRST_PAGES_SHARE, list);
  });

  const pages: Page[] = [];
  for (const list of lists) {
    const total = totals.get(list) ?? 0;
    for (let offset = PAGE_SIZE; offset < total; offset += PAGE_SIZE) {
      pages.push({ list, offset });
    }
  }
  let readCount = 0;
  await inParallel(pages, CONCURRENT_PAGES, async (page) => {
    await readPage(client, page);
    readCount += 1;
    const share = readCount / pages.length;
    onRead(FIRST_PAGES_SHARE + share * (1 - FIRST_PAGES_SHARE), page.list);
  });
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
  onProgress: ShareCallback = () => {},
): Promise<Scan> {
  const { blockIds, liveBlockIds } = await readBlocks(
    client,
    usage,
    (share, name) => onProgress(share * BLOCKS_SHARE, name),
  );
  if (blockIds.size === 0 && liveBlockIds.size === 0) {
    return { records: [], issues: [], hiddenBlocksCount: 0 };
  }

  // The parents come after the blocks, so a block that someone adds in the
  // meantime doesn't look like one without a parent
  const { parents, infos } = await readParents(client, usage, (share, name) =>
    onProgress(BLOCKS_SHARE + share * (PARENTS_SHARE - BLOCKS_SHARE), name),
  );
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
    (share, batch) =>
      onProgress(
        PARENTS_SHARE + share * (1 - PARENTS_SHARE),
        usage.itemTypes.get(infos.get(batch[0])?.modelId ?? '')?.name,
      ),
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

/** Reads the IDs of all the blocks, in the drafts and in the live versions */
async function readBlocks(
  client: CMAClient,
  { block }: BlockUsage,
  onProgress: ShareCallback,
) {
  const blockIds = new Set<string>();
  const liveBlockIds = new Set<string>();
  const listInto = (ids: Set<string>, version: Version): ItemList => ({
    itemTypeId: block.id,
    version,
    collect: ({ id }) => ids.add(id),
  });
  await readLists(
    client,
    [listInto(blockIds, 'current'), listInto(liveBlockIds, 'published')],
    (share) => onProgress(share, block.name),
  );
  return { blockIds, liveBlockIds };
}

/** Reads which block is inside which block or record, and all the records */
async function readParents(
  client: CMAClient,
  usage: BlockUsage,
  onProgress: ShareCallback,
) {
  const parents = new Map<string, string>();
  const infosByModel = new Map<string, Map<string, RecordInfo>>();
  const lists = [...usage.fields].map(([itemTypeId, fields]): ItemList => {
    const isBlock = usage.itemTypes.get(itemTypeId)?.modular_block;
    if (!isBlock) infosByModel.set(itemTypeId, new Map());
    return {
      itemTypeId,
      version: 'current',
      collect: ({ id, attributes, meta }) => {
        const children = fields.flatMap((field) =>
          blockIdsIn(field, attributes[field.apiKey]),
        );
        for (const childId of children) parents.set(childId, id);
        infosByModel.get(itemTypeId)?.set(id, { modelId: itemTypeId, meta });
      },
    };
  });
  await readLists(client, lists, (share, { itemTypeId }) =>
    onProgress(share, usage.itemTypes.get(itemTypeId)?.name),
  );

  // The records of a model stay together, in the order of the models
  const infos = new Map([...infosByModel.values()].flatMap((all) => [...all]));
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
  onBatch: (share: number, batch: string[]) => void,
) {
  const unchanged = new Set<string>();
  const changed = new Set<string>();
  const foundBlocks = new Set<string>();

  const batches = chunk(ids, NESTED_PAGE_SIZE);
  for (const [index, batch] of batches.entries()) {
    onBatch(index / batches.length, batch);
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

export const ANALYSIS_STEP = 'Looking for the block';

/** Looks at where a block is used, without changing anything */
export async function analyzeBlock(
  client: CMAClient,
  blockId: string,
  onProgress: ProgressCallback,
): Promise<BlockAnalysis> {
  const usage = await loadBlockUsage(client, blockId);
  const { records, issues, hiddenBlocksCount } = await scanRecords(
    client,
    usage,
    null,
    stepProgress(onProgress, ANALYSIS_STEP, 0, 100),
  );
  return { usage, recordsCount: records.length, issues, hiddenBlocksCount };
}
