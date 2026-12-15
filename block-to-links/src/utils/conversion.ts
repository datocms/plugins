/**
 * Converts a block into a model without putting its content at risk:
 *
 * 1. Copy: create the model, a record for each block, and the links to them.
 *    The blocks stay where they are, so stopping here loses nothing.
 * 2. Check, only to replace the block: read everything again and compare each
 *    block with its record, until there's nothing left to copy.
 * 3. Replace: delete the block. These are a few schema changes.
 *
 * Every step can run again after it stopped halfway. The plugin parameters
 * keep the conversion until it ends, to continue it or to undo it.
 *
 * @module utils/conversion
 */

import { ApiError, generateId } from '@datocms/cma-client-browser';
import type {
  BlockUsage,
  CMAClient,
  Conversion,
  ConversionResult,
  ProgressCallback,
  RecordIssue,
} from '../types';
import {
  type BlockGroup,
  groupBlocks,
  hasContent,
  linkChanges,
  recordContent,
  type Values,
} from './content';
import {
  type AffectedRecord,
  chunk,
  fetchNested,
  NESTED_PAGE_SIZE,
  type NestedRecord,
  scanRecords,
  withTitles,
} from './records';
import {
  addSchema,
  assertUsageIsPlanned,
  mustPublishFirst,
  planConversion,
  removeSchema,
  replaceBlock,
} from './schema';
import { directFields, loadBlockUsage } from './usage';

/** How many records change at the same time. The API limits the requests */
const CONCURRENT_RECORDS = 5;
const CONCURRENT_COPIES = 3;

/** How many times a record is read again when someone else changes it */
const MAX_ATTEMPTS = 3;

/** How many times the copies are checked while the records keep changing */
const MAX_CHECKS = 4;

/** With this many records in trouble, the rest won't do any better */
const MAX_ISSUES = 25;

export type PluginRef = { client: CMAClient; pluginId: string };

/** Some records couldn't be converted, so the block can't be deleted */
export class RecordIssuesError extends Error {
  constructor(
    message: string,
    readonly issues: RecordIssue[],
  ) {
    super(message);
  }
}

// =============================================================================
// The unfinished conversion, in the plugin parameters
// =============================================================================

export async function loadConversion({
  client,
  pluginId,
}: PluginRef): Promise<Conversion | null> {
  const { parameters } = await client.plugins.find(pluginId);
  return (parameters.conversion as Conversion | undefined) ?? null;
}

async function saveConversion(
  { client, pluginId }: PluginRef,
  conversion: Conversion | null,
): Promise<void> {
  const { parameters } = await client.plugins.find(pluginId);
  const { conversion: _previous, ...rest } = parameters;
  await client.plugins.update(pluginId, {
    parameters: conversion ? { ...rest, conversion } : rest,
  });
}

/**
 * Moves the conversion to another stage, unless it changed elsewhere: someone
 * may have undone it in another tab while this one was running.
 */
async function enterStage(
  plugin: PluginRef,
  conversion: Conversion,
  stage: Conversion['stage'],
): Promise<Conversion> {
  const saved = await loadConversion(plugin);
  if (
    saved?.model.id !== conversion.model.id ||
    (saved.stage !== conversion.stage && saved.stage !== stage)
  ) {
    throw new Error(
      'This conversion changed in another tab, or someone else is working on it. Reload the page.',
    );
  }
  const next = { ...conversion, stage };
  await saveConversion(plugin, next);
  return next;
}

// =============================================================================
// Conversion
// =============================================================================

export async function startConversion(
  plugin: PluginRef,
  blockId: string,
  options: { replace: boolean; publish: boolean },
  onProgress: ProgressCallback,
): Promise<ConversionResult> {
  if (await loadConversion(plugin)) {
    throw new Error("Another conversion isn't finished. Reload the page.");
  }
  const usage = await loadBlockUsage(plugin.client, blockId);
  const conversion = await planConversion(
    plugin.client,
    usage,
    generateId(),
    options,
  );
  await saveConversion(plugin, conversion);
  return runConversion(plugin, conversion, onProgress, { fresh: true });
}

/** Runs a conversion to its end, from wherever it stopped */
export async function runConversion(
  plugin: PluginRef,
  conversion: Conversion,
  onProgress: ProgressCallback,
  { fresh = false } = {},
): Promise<ConversionResult> {
  const { client } = plugin;
  const { block, model, linksFields, textFields } = conversion;
  onProgress({ step: 'Creating the model', percentage: 0 });

  const itemTypes = await client.itemTypes.list();
  const blockExists = itemTypes.some(({ id }) => id === block.id);
  const skipped = blockExists
    ? await copyUntilDone(client, conversion, onProgress, fresh)
    : [];

  let warnings: string[] = [];
  if (conversion.replace) {
    onProgress({ step: 'Deleting the original block', percentage: 95 });
    await enterStage(plugin, conversion, 'replacing');
    warnings = await replaceBlock(client, conversion);
  }
  const { api_key: modelApiKey } = await client.itemTypes.find(model.id);
  const result = {
    modelApiKey,
    recordsCount: await countRecords(client, model.id),
    fieldsCount: linksFields.length + textFields.length,
    skipped,
    warnings,
  };
  await saveConversion(plugin, null);
  return result;
}

async function countRecords(client: CMAClient, modelId: string) {
  const { meta } = await client.items.rawList({
    filter: { type: modelId },
    version: 'current',
    page: { limit: 1 },
  });
  return meta.total_count;
}

/**
 * Copies the blocks. Before a block is deleted, it goes through all of them
 * again until a pass finds that every block has the same content as its record.
 *
 * @returns The records left as they were
 */
async function copyUntilDone(
  client: CMAClient,
  conversion: Conversion,
  onProgress: ProgressCallback,
  fresh: boolean,
): Promise<RecordIssue[]> {
  const siteLocales = (await client.site.find()).locales;
  const usage = await loadBlockUsage(client, conversion.block.id);
  assertUsageIsPlanned(usage, conversion);
  await addSchema(client, usage, conversion, siteLocales, (label) =>
    onProgress({
      step: 'Creating the model',
      details: `Adding the field “${label}”`,
      percentage: 0,
    }),
  );

  const firstPass = await copyBlocks(client, conversion, siteLocales, {
    lookForCopies: !fresh,
    onProgress: (details, share) =>
      onProgress({
        step: 'Copying the blocks',
        details,
        percentage: 5 + share * 75,
      }),
  });
  if (!conversion.replace) return firstPass.issues;

  let pass = firstPass;
  for (let count = 0; count < MAX_CHECKS; count++) {
    if (pass.issues.length > 0) {
      throw new RecordIssuesError(
        "Some records couldn't be converted, so the original block wasn't deleted.",
        pass.issues,
      );
    }
    pass = await copyBlocks(client, conversion, siteLocales, {
      lookForCopies: true,
      onProgress: (details, share) =>
        onProgress({
          step: 'Checking the copies',
          details,
          percentage: 80 + share * 15,
        }),
    });
    if (pass.changesCount === 0 && pass.issues.length === 0) return [];
  }
  throw new RecordIssuesError(
    "The records keep changing, so the original block wasn't deleted. Continue when nobody is editing them.",
    pass.issues,
  );
}

type CopyResult = {
  /** How many records had to change: none when everything was already there */
  changesCount: number;
  issues: RecordIssue[];
};

type CopyJob = {
  client: CMAClient;
  usage: BlockUsage;
  conversion: Conversion;
  siteLocales: string[];
  /** The records of the new model that already exist */
  copies: Map<string, NestedRecord>;
};

/** Makes a record from each block and links it, where it isn't done yet */
async function copyBlocks(
  client: CMAClient,
  conversion: Conversion,
  siteLocales: string[],
  options: {
    lookForCopies: boolean;
    onProgress: (details: string, share: number) => void;
  },
): Promise<CopyResult> {
  const usage = await loadBlockUsage(client, conversion.block.id);
  assertUsageIsPlanned(usage, conversion);

  const scan = await scanRecords(client, usage, conversion, (count) =>
    options.onProgress(`${count} records and blocks read`, 0),
  );
  if (conversion.replace && scan.hiddenBlocksCount > 0) {
    throw new Error(hiddenBlocksMessage(scan.hiddenBlocksCount));
  }

  const issues = scan.issues.filter(
    ({ onlyOnReplace }) => conversion.replace || !onlyOnReplace,
  );
  const withIssues = new Set(issues.map(({ recordId }) => recordId));
  const todo = scan.records.filter(({ id }) => !withIssues.has(id));
  const result: CopyResult = { changesCount: 0, issues };
  const newIssues: RecordIssue[] = [];
  let doneCount = 0;

  for (const batch of chunk(todo, NESTED_PAGE_SIZE)) {
    const records = await fetchNested(
      client,
      batch.map(({ id }) => id),
    );
    const job: CopyJob = {
      client,
      usage,
      conversion,
      siteLocales,
      copies: options.lookForCopies
        ? await findCopies(client, usage, conversion, records)
        : new Map(),
    };

    await inParallel(records, CONCURRENT_RECORDS, async (record) => {
      const affected = batch.find(({ id }) => id === record.id);
      if (!affected) return;
      try {
        if (await convertRecord(job, record, affected)) {
          result.changesCount += 1;
        }
      } catch (error) {
        const reason = recordProblem(error);
        if (!reason || newIssues.length >= MAX_ISSUES) throw error;
        newIssues.push({
          recordId: record.id,
          modelId: affected.modelId,
          title: '',
          reason,
          onlyOnReplace: false,
        });
      }
      doneCount += 1;
      options.onProgress(
        `${doneCount} of ${todo.length} records`,
        doneCount / todo.length,
      );
    });
  }

  result.issues = [...issues, ...(await withTitles(client, usage, newIssues))];
  return result;
}

export function hiddenBlocksMessage(count: number): string {
  return `${count === 1 ? 'One block is in a record' : `${count} blocks are in records`} that your role can't see, so the original block can't be deleted.`;
}

async function findCopies(
  client: CMAClient,
  usage: BlockUsage,
  { model }: Conversion,
  records: NestedRecord[],
): Promise<Map<string, NestedRecord>> {
  const groups = await Promise.all(
    records.map((record) =>
      groupBlocks(usage, model.id, record, record.item_type.id),
    ),
  );
  const ids = groups.flat().map(({ recordId }) => recordId);
  const copies = new Map<string, NestedRecord>();
  await inParallel(
    chunk(ids, NESTED_PAGE_SIZE),
    CONCURRENT_RECORDS,
    async (batch) => {
      for (const copy of await fetchNested(client, batch)) {
        copies.set(copy.id, copy);
      }
    },
  );
  return copies;
}

/**
 * Converts the blocks of one record. If that fails, it takes the copies away.
 *
 * @returns Whether something had to change
 */
async function convertRecord(
  job: CopyJob,
  record: NestedRecord,
  affected: AffectedRecord,
): Promise<boolean> {
  /** The copies that nothing links to yet */
  const created = new Set<string>();
  try {
    let latest: NestedRecord | undefined = record;
    for (let attempt = 1; latest && attempt <= MAX_ATTEMPTS; attempt++) {
      const changed = await copyAndLink(job, latest, affected, created);
      if (changed !== undefined) return changed;
      [latest] = await fetchNested(job.client, [record.id]);
    }
    throw new RecordError('Someone is changing it');
  } catch (error) {
    if (recordProblem(error)) {
      await Promise.allSettled(
        [...created].map((id) => job.client.items.destroy(id)),
      );
    }
    throw error;
  }
}

/**
 * Copies the blocks of a record and links the copies, with a single save.
 *
 * @returns Whether something had to change, or nothing when someone else saved
 * the record after it was read
 */
async function copyAndLink(
  job: CopyJob,
  record: NestedRecord,
  { modelId, live, version }: AffectedRecord,
  created: Set<string>,
): Promise<boolean | undefined> {
  const { client, usage, conversion } = job;
  const draftMode = usage.itemTypes.get(modelId)?.draft_mode_active === true;
  // A draft saved since the scan has changes that must not go live
  const isLive =
    record.meta.status === 'published' ||
    (live && record.meta.current_version === version);
  const goesLive = !draftMode || (isLive && conversion.publish);
  const groups = await groupBlocks(usage, conversion.model.id, record, modelId);

  let copied = false;
  await inParallel(groups, CONCURRENT_COPIES, async (group) => {
    if (await saveCopy(job, group, goesLive, created)) copied = true;
  });

  const changes = linkChanges(usage, conversion, groups, record, modelId);
  const linked = Object.keys(changes).length > 0;
  if (linked && !(await save(client, record, changes))) return undefined;
  created.clear();

  const publishes =
    goesLive && draftMode && (linked || record.meta.status === 'updated');
  if (publishes) await client.items.publish(record.id);
  return copied || linked || publishes;
}

/** @returns False when someone else saved the record after it was read */
async function save(
  client: CMAClient,
  { id, meta }: NestedRecord,
  changes: Values,
): Promise<boolean> {
  try {
    await client.items.update(id, {
      ...changes,
      meta: { current_version: meta.current_version },
    });
    return true;
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.findError('STALE_ITEM_VERSION') !== undefined
    ) {
      return false;
    }
    throw error;
  }
}

/** @returns Whether the copy had to change */
async function saveCopy(
  { client, conversion, siteLocales, copies }: CopyJob,
  group: BlockGroup,
  goesLive: boolean,
  created: Set<string>,
): Promise<boolean> {
  const { model } = conversion;
  const { recordId } = group;
  const content = recordContent(group, model.localized, siteLocales);
  const copy = copies.get(recordId);
  const publishes = goesLive && model.draftMode;

  if (copy && hasContent(copy, content)) {
    if (!publishes || copy.meta.status === 'published') return false;
    await client.items.publish(recordId);
    return true;
  }

  const isNew =
    !copy &&
    !created.has(recordId) &&
    (await createRecord(client, recordId, model.id, content));
  if (isNew) created.add(recordId);
  else await client.items.update(recordId, content);

  // A new record goes live with the record that links it, if its field allows
  if (publishes && (!isNew || mustPublishFirst(conversion))) {
    await client.items.publish(recordId);
  }
  return true;
}

/** @returns False when the record exists: an earlier answer got lost */
async function createRecord(
  client: CMAClient,
  id: string,
  modelId: string,
  content: Values,
): Promise<boolean> {
  try {
    await client.items.create({
      id,
      item_type: { type: 'item_type', id: modelId },
      ...content,
    });
    return true;
  } catch (error) {
    const exists =
      error instanceof ApiError &&
      error.findError('INVALID_FIELD', {
        field: 'public_id',
        code: 'VALIDATION_UNIQUENESS',
      }) !== undefined;
    if (exists) return false;
    throw error;
  }
}

/** A problem with a single record: the conversion goes on with the others */
class RecordError extends Error {}

/** Why a single record was refused, or nothing when the problem is wider */
function recordProblem(error: unknown): string | undefined {
  if (error instanceof RecordError) return error.message;
  if (!(error instanceof ApiError)) return undefined;
  const { status } = error.response;
  if (status < 400 || status >= 500 || status === 401 || status === 429) {
    return undefined;
  }
  if (error.findError('ITEM_LOCKED')) return 'Someone is editing it';
  if (error.findError('INSUFFICIENT_PERMISSIONS')) {
    return "Your role can't change it";
  }
  if (error.findError('UNPUBLISHED_LINK')) {
    return 'Links to unpublished records';
  }
  if (error.findError('INVALID_FIELD')) return 'Has validation errors';
  return error.errors[0]?.attributes.code ?? 'The API refused the change';
}

// =============================================================================
// Undo
// =============================================================================

/** Removes everything that an unfinished conversion added */
export async function undoConversion(
  plugin: PluginRef,
  conversion: Conversion,
  onProgress: ProgressCallback,
): Promise<void> {
  const { client } = plugin;
  if (conversion.stage === 'replacing') {
    throw new Error('The original block is already being deleted.');
  }
  const undoing = await enterStage(plugin, conversion, 'undoing');
  const usage = await loadBlockUsage(client, conversion.block.id);

  if (
    conversion.textFields.length > 0 &&
    usage.itemTypes.has(conversion.model.id)
  ) {
    onProgress({ step: 'Removing the links', percentage: 0 });
    const { records } = await scanRecords(client, usage, undoing);
    let doneCount = 0;
    for (const batch of chunk(records, NESTED_PAGE_SIZE)) {
      const ids = batch.map(({ id }) => id);
      await inParallel(
        await fetchNested(client, ids),
        CONCURRENT_RECORDS,
        (record) => unlinkRecord(client, usage, undoing, record),
      );
      doneCount += batch.length;
      onProgress({
        step: 'Removing the links',
        details: `${doneCount} of ${records.length} records`,
        percentage: (doneCount / records.length) * 60,
      });
    }
  }

  onProgress({ step: 'Removing the new model', percentage: 60 });
  await removeSchema(client, usage.itemTypes, undoing);

  // The records that were published have a newer draft now, with the same
  // content. Publish it, so they don't look as if someone had changed them
  onProgress({ step: 'Checking the records', percentage: 80 });
  if (directFields(usage).length > 0) {
    const { records } = await scanRecords(client, usage, undoing);
    await inParallel(
      records.filter(({ status, live }) => status === 'updated' && live),
      CONCURRENT_RECORDS,
      async ({ id }) => {
        await ignoreRecordProblems(() => client.items.publish(id));
      },
    );
  }
  await saveConversion(plugin, null);
}

async function unlinkRecord(
  client: CMAClient,
  usage: BlockUsage,
  conversion: Conversion,
  record: NestedRecord,
): Promise<void> {
  const modelId = record.item_type.id;
  const groups = await groupBlocks(usage, conversion.model.id, record, modelId);
  const changes = linkChanges(
    usage,
    conversion,
    groups,
    record,
    modelId,
    false,
  );
  if (Object.keys(changes).length === 0) return;

  // Deleting the model removes the links anyway. What stays is an empty line
  await ignoreRecordProblems(() => save(client, record, changes));
}

async function ignoreRecordProblems(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    if (!recordProblem(error)) throw error;
    console.warn('A record was left as it is:', error);
  }
}

// =============================================================================
// Helpers
// =============================================================================

/**
 * Runs `fn` on every item, a few at a time. After an error it starts no other
 * item, and waits for the ones that are running before it throws.
 */
async function inParallel<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  const queue = items.values();
  const errors: unknown[] = [];
  const worker = async () => {
    for (const item of queue) {
      if (errors.length > 0) return;
      try {
        await fn(item);
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  if (errors.length > 0) throw errors[0];
}
