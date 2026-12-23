import type { Client } from '@datocms/cma-client-browser';
import {
  isObject,
  type JsonObject,
  type RawSchema,
  type Resource,
  streamingCopyUrl,
  type UploadLine,
} from './dump/format';
import { isLegacyId } from './plan/ids';
import {
  parseSchema,
  type Schema,
  schemaDifferences,
} from './schema/schema';
import type { Prepared } from './prepare';

export const DUPLICATE_PROJECT_DOCS =
  'https://www.datocms.com/docs/plans-pricing-and-billing/duplicate-delete#duplicate-project';

/** The result of one check; an `error` rules the import out. */
export type Finding = {
  level: 'ok' | 'warning' | 'error';
  title: string;
  details?: string[];
  /** Solved by importing into a schema-only duplicate of the source. */
  duplicate?: true;
};

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** The parts that apply, as “a, b and c”. */
function sentenceList(parts: (string | false)[]): string {
  const kept = parts.filter((part): part is string => part !== false);
  return kept.length > 1
    ? `${kept.slice(0, -1).join(', ')} and ${kept[kept.length - 1]}`
    : (kept[0] ?? '');
}

const MODELS_PER_COUNT = 50;

/**
 * How many records of the given models and assets the environment holds, and
 * which asset folders. A list of records with no model named has the blocks
 * in it too, so records are counted model by model.
 */
export async function contentCounts(client: Client, modelIds: string[]) {
  const groups: string[][] = [];
  for (let at = 0; at < modelIds.length; at += MODELS_PER_COUNT)
    groups.push(modelIds.slice(at, at + MODELS_PER_COUNT));
  const [records, uploads, folders] = await Promise.all([
    Promise.all(
      groups.map((group) =>
        client.items.rawList({
          version: 'current',
          filter: { type: group.join(',') },
          page: { limit: 1 },
        }),
      ),
    ),
    client.uploads.rawList({ page: { limit: 1 } }),
    client.uploadCollections.list(),
  ]);
  return {
    records: records.reduce((sum, page) => sum + page.meta.total_count, 0),
    uploads: uploads.meta.total_count,
    folderIds: folders.map((folder) => folder.id),
  };
}

/** The models that hold records: every model that is not a block. */
export const recordModelIds = (schema: Schema): string[] =>
  [...schema.models.values()]
    .filter((model) => !model.block)
    .map((model) => model.id);

/**
 * Whether the current user may create and publish any record and asset here.
 * Null when the role cannot be read.
 */
async function hasFullAccess(
  client: Client,
  environment: string,
): Promise<boolean | null> {
  try {
    const actor: JsonObject = { ...(await client.users.findMe()) };
    if (
      actor.type === 'account' ||
      actor.type === 'organization' ||
      (actor.type === 'access_token' && actor.hardcoded_type === 'admin')
    )
      return true;
    if (!isObject(actor.role) || typeof actor.role.id !== 'string') return false;
    const role: JsonObject = { ...(await client.roles.find(actor.role.id)) };
    const permissions = isObject(role.meta) ? role.meta.final_permissions : null;
    if (!isObject(permissions)) return false;
    const rules = (value: unknown) =>
      Array.isArray(value) ? value.filter(isObject) : [];
    const here = (rule: JsonObject) => rule.environment === environment;
    const everything = (rule: JsonObject) =>
      here(rule) &&
      rule.action === 'all' &&
      !rule.item_type &&
      !rule.workflow &&
      !rule.on_stage &&
      !rule.upload_collection &&
      (rule.on_creator ?? 'anyone') === 'anyone' &&
      (rule.localization_scope ?? 'all') === 'all';
    return (
      rules(permissions.positive_item_type_permissions).some(everything) &&
      rules(permissions.positive_upload_permissions).some(everything) &&
      !rules(permissions.negative_item_type_permissions).some(here) &&
      !rules(permissions.negative_upload_permissions).some(here)
    );
  } catch {
    return null;
  }
}

/**
 * What the dump's project and this one set differently that changes a value
 * on its way in. A duplicated project has the same settings.
 */
function settingFindings(dump: Resource, here: Resource): Finding[] {
  if (!dump.meta || !here.meta) return [];
  const active = (site: Resource, update: string) =>
    Boolean(site.meta?.[update]);
  const zone = (site: Resource) => String(site.attributes.timezone ?? '');
  const findings: Finding[] = [];
  const improved = active(dump, 'improved_timezone_management');
  if (improved !== active(here, 'improved_timezone_management'))
    findings.push({
      level: 'error',
      title: `Dates and times would shift: the “Improved API timezone management” update is active in ${improved ? 'the source project and not in this one' : 'this project and was not in the source project'}.`,
      duplicate: true,
    });
  else if (!improved && zone(dump) !== zone(here))
    findings.push({
      level: 'error',
      title: `Dates and times would shift: the source project’s time zone is ${zone(dump)} and this project’s is ${zone(here)}. Set this project’s time zone to ${zone(dump)} in the project settings.`,
    });
  if (
    active(dump, 'milliseconds_in_datetime') &&
    !active(here, 'milliseconds_in_datetime')
  )
    findings.push({
      level: 'warning',
      title:
        'Dates and times will lose their milliseconds: the “Milliseconds in datetime” update is active in the source project and not in this one.',
    });
  return findings;
}

const megabytes = (bytes: number) =>
  `${(bytes / 1_000_000).toLocaleString('en', { maximumFractionDigits: 1 })} MB`;

/**
 * What of the dump goes over this project's plan, which the API would refuse
 * halfway through. Plans billed by account do not say how many records and
 * how much storage are left, so those two are checked only where they can be.
 */
async function limitFindings(
  prepared: Prepared,
  client: Client,
): Promise<Finding[]> {
  const [info, limits] = await Promise.all([
    client.publicInfo.find().catch(() => null),
    client.subscriptionLimits.list().catch(() => []),
  ]);
  const findings: Finding[] = [];
  const { plan, uploads } = prepared;
  const extras = info?.extras;
  if (extras) {
    const tooLarge = uploads.filter(
      (upload) => upload.size > extras.maximum_single_upload_bytes,
    );
    if (tooLarge.length > 0)
      findings.push({
        level: 'error',
        title: `${plural(tooLarge.length, 'asset is', 'assets are')} larger than the ${megabytes(extras.maximum_single_upload_bytes)} this project’s plan allows for one file.`,
        details: [
          `For example: ${tooLarge
            .slice(0, 5)
            .map((upload) => upload.filename)
            .join(', ')}.`,
        ],
      });
    if (plan.largest.blocks > extras.blocks_per_item)
      findings.push({
        level: 'error',
        title: `The record ${plan.largest.blocksIn} has ${plan.largest.blocks} blocks, and this project’s plan allows ${extras.blocks_per_item} in one record.`,
      });
    if (plan.largest.depth > extras.blocks_depth)
      findings.push({
        level: 'error',
        title: `The record ${plan.largest.depthIn} nests blocks ${plan.largest.depth} levels deep, and this project’s plan allows ${extras.blocks_depth}.`,
      });
  }
  const limitOf = (code: string) =>
    limits.find((limit) => limit.code === code)?.limit ?? null;
  const records = limitOf('items');
  if (records !== null && plan.records.length > records)
    findings.push({
      level: 'error',
      title: `The dump has ${plural(plan.records.length, 'record')}, and this project’s plan allows ${records}.`,
    });
  const storage = limitOf('uploadable_bytes');
  const bytes = uploads.reduce((sum, upload) => sum + upload.size, 0);
  if (storage !== null && bytes > storage)
    findings.push({
      level: 'error',
      title: `The dump’s assets take ${megabytes(bytes)}, and this project’s plan allows ${megabytes(storage)}.`,
    });
  return findings;
}

/** Whether the source project still hands out a video's original file. */
async function servesOriginal(video: UploadLine): Promise<boolean> {
  try {
    const response = await fetch(video.url);
    await response.body?.cancel();
    return response.ok;
  } catch {
    return true;
  }
}

/**
 * Checks a prepared dump against the environment it would be imported into,
 * without writing anything.
 */
export async function preflight(
  prepared: Prepared,
  client: Client,
  target: { environment: string; primary: boolean },
): Promise<Finding[]> {
  const findings: Finding[] = [];
  const { plan, dump } = prepared;

  if (prepared.problems.length === 0)
    findings.push({ level: 'ok', title: 'The dump is complete.' });
  for (const problem of prepared.problems)
    findings.push({
      level: 'error',
      title: problem.message,
      details: problem.examples.length
        ? [`For example: ${problem.examples.join(', ')}.`]
        : undefined,
    });

  const [site, workflows, access, webhooks, limits] = await Promise.all([
    client.site.rawFind({ include: 'item_types,item_types.fields' }),
    client.workflows.list(),
    hasFullAccess(client, target.environment),
    client.webhooks.list().catch(() => []),
    limitFindings(prepared, client),
  ]);
  const here = parseSchema({ site, workflows } as unknown as RawSchema);
  const counts = await contentCounts(client, recordModelIds(here));
  const differences = schemaDifferences(prepared.schema, here);
  if (differences.length === 0)
    findings.push({
      level: 'ok',
      title: `This project has the same schema as the dump (fingerprint ${prepared.fingerprint}).`,
    });
  else
    findings.push({
      level: 'error',
      title: 'This project does not have the same schema as the dump.',
      duplicate: true,
      details: [
        ...differences.slice(0, 20),
        ...(differences.length > 20
          ? [`And ${differences.length - 20} more differences.`]
          : []),
      ],
    });

  findings.push(
    ...settingFindings(
      dump.schema.site.data,
      (site as unknown as RawSchema['site']).data,
    ),
  );

  // A project duplicated with its schema only comes with the asset folders
  // of the source, under the same IDs: those are used as they are.
  const inDump = new Set(prepared.folders.map((folder) => folder.id));
  const shared = counts.folderIds.filter((id) => inDump.has(id));
  const extra = counts.folderIds.length - shared.length;
  if (counts.records + counts.uploads + extra === 0)
    findings.push({
      level: 'ok',
      title:
        shared.length > 0
          ? `This environment has no content, only ${plural(shared.length, 'asset folder')} of the dump.`
          : 'This environment has no content.',
    });
  else
    findings.push({
      level: 'error',
      title: `This environment is not empty: it has ${sentenceList([
        counts.records > 0 && plural(counts.records, 'record'),
        counts.uploads > 0 && plural(counts.uploads, 'asset'),
        extra > 0 &&
          `${plural(extra, 'asset folder')} the dump does not have`,
      ])}.`,
      duplicate: true,
    });
  findings.push(...limits);

  if (access === false)
    findings.push({
      level: 'error',
      title:
        'Your role cannot create and publish every record and asset in this environment. Ask an administrator to run the import.',
    });

  const legacyIds =
    prepared.legacyIds - shared.filter((id) => isLegacyId(id)).length;
  if (legacyIds > 0)
    findings.push({
      level: 'warning',
      title: `${plural(legacyIds, 'numeric ID')} will change. New records and assets cannot have a numeric ID, so each gets a new one. Links and references follow, and the report lists old against new.`,
    });
  if (plan.counts.schedules > 0)
    findings.push({
      level: 'warning',
      title: `${plural(plan.counts.schedules, 'scheduled publishing or unpublishing', 'scheduled publishings and unpublishings')} will not be imported.`,
    });
  const active = webhooks.filter((webhook) => webhook.enabled).length;
  if (active > 0)
    findings.push({
      level: 'warning',
      title: `${plural(active, 'webhook is', 'webhooks are')} active in this project and will be called for every imported record and asset.`,
    });
  if (!dump.manifest.includesAssets && prepared.uploads.length > 0) {
    findings.push({
      level: 'warning',
      title:
        'The dump has no asset files. They will be downloaded from the source project, which must still exist.',
    });
    const videos = prepared.uploads.filter((upload) => upload.mux_playback_id);
    if (videos.length > 0 && !(await servesOriginal(videos[0]))) {
      const lost = videos.filter((video) => !streamingCopyUrl(video));
      if (lost.length > 0)
        findings.push({
          level: 'error',
          title: `${plural(lost.length, 'video')} cannot be downloaded: the source project does not hand out original video files, and ${lost.length === 1 ? 'this one has' : 'these have'} no streaming copy to download. Remove ${lost.length === 1 ? 'it' : 'them'} from the source project, or wait until DatoCMS has processed ${lost.length === 1 ? 'it' : 'them'}, and export again.`,
          details: [
            `For example: ${lost
              .slice(0, 5)
              .map((video) => video.filename)
              .join(', ')}.`,
          ],
        });
      if (videos.length > lost.length)
        findings.push({
          level: 'warning',
          title: `The source project does not hand out original video files. ${plural(videos.length - lost.length, 'video')} will be imported from the streaming copy, which is another encoding of the same video and can be of lower quality. To import the originals, turn off “Block serving URLs for raw video assets” in the source project’s Asset CDN settings, and turn it on again after the import.`,
        });
    }
  }
  if (target.primary)
    findings.push({
      level: 'warning',
      title:
        'This is the primary environment. An import that fails halfway cannot be undone here; a sandbox environment can be deleted and forked again.',
    });
  return findings;
}
