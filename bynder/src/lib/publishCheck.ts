import { buildClient } from '@datocms/cma-client-browser';
import type { OnBeforeItemsPublishCtx } from 'datocms-plugin-sdk';
import {
  collectAssets,
  countLabel,
  findUnavailableAssets,
  type UnavailableAsset,
} from './assets';
import { BynderClient } from './bynderClient';
import { isConnectionComplete, normalizePluginParameters } from './parameters';

/** A record as the host hands it to the hook */
type PublishedItem = { id: string; attributes: unknown };

/** The API's limit for a page of records with their blocks */
const NESTED_PAGE_SIZE = 30;

/** The names that a message lists before "and N more" */
const NAMED_ASSETS = 5;

/**
 * The records with their blocks. The host hands the hook records whose block
 * fields hold only the IDs of the blocks, so a Bynder field inside a block
 * needs the records read again.
 */
async function readWithBlocks(
  items: readonly PublishedItem[],
  ctx: OnBeforeItemsPublishCtx,
  apiToken: string,
): Promise<unknown[]> {
  const client = buildClient({
    apiToken,
    environment: ctx.environment,
    ...(ctx.cmaBaseUrl ? { baseUrl: ctx.cmaBaseUrl } : {}),
  });

  const attributes: unknown[] = [];
  for (let start = 0; start < items.length; start += NESTED_PAGE_SIZE) {
    const ids = items
      .slice(start, start + NESTED_PAGE_SIZE)
      .map(({ id }) => id);
    // biome-ignore lint/performance/noAwaitInLoops: one page at a time, as the API asks.
    const { data } = await client.items.rawList({
      filter: { ids: ids.join(',') },
      nested: true,
      version: 'current',
      page: { limit: NESTED_PAGE_SIZE },
    });
    for (const item of data) attributes.push(item.attributes);
  }
  return attributes;
}

function quoted(names: readonly string[]): string {
  const shown = names.slice(0, NAMED_ASSETS).map((name) => `“${name}”`);
  const rest = names.length - shown.length;
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`;
  if (shown.length < 2) return shown.join('');
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

/** What's wrong, in one sentence or two: the archived ones, then the deleted */
export function unavailableMessage(unavailable: readonly UnavailableAsset[]) {
  const names = (reason: UnavailableAsset['reason']) =>
    unavailable
      .filter((entry) => entry.reason === reason)
      .map(({ asset }) => asset.name);
  const archived = names('archived');
  const deleted = names('deleted');

  const sentences: string[] = [];
  if (archived.length > 0) {
    sentences.push(
      `${quoted(archived)} ${archived.length === 1 ? 'is' : 'are'} archived in Bynder.`,
    );
  }
  if (deleted.length > 0) {
    sentences.push(
      `${quoted(deleted)} ${deleted.length === 1 ? 'is' : 'are'} no longer in Bynder.`,
    );
  }
  return sentences.join(' ');
}

/**
 * Runs before records are published from DatoCMS. When they use assets that
 * Bynder archived or deleted, asks the editor to confirm or stops the
 * publication, as the plugin settings say. Returns false to stop it.
 *
 * A check that can't run (Bynder doesn't answer, the token is refused) never
 * stops a publication: the editor gets a warning instead.
 */
export async function checkBeforePublish(
  items: readonly PublishedItem[],
  ctx: OnBeforeItemsPublishCtx,
): Promise<boolean> {
  const parameters = normalizePluginParameters(
    ctx.plugin.attributes.parameters,
  );
  if (parameters.publishCheck === 'off' || !isConnectionComplete(parameters)) {
    return true;
  }

  let unavailable: UnavailableAsset[];
  try {
    const fields = await ctx.loadFieldsUsingPlugin();
    if (fields.length === 0) return true;

    const insideBlocks = fields.some(
      (field) =>
        ctx.itemTypes[field.relationships.item_type.data.id]?.attributes
          .modular_block,
    );
    const values =
      insideBlocks && ctx.currentUserAccessToken
        ? await readWithBlocks(items, ctx, ctx.currentUserAccessToken)
        : items.map((item) => item.attributes);

    const assets = collectAssets(values);
    if (assets.length === 0) return true;

    unavailable = await findUnavailableAssets(
      new BynderClient(parameters),
      assets,
    );
  } catch {
    void ctx.customToast({
      type: 'warning',
      message:
        "Couldn't check the Bynder assets before publishing. The publication goes on.",
      dismissAfterTimeout: true,
    });
    return true;
  }

  if (unavailable.length === 0) return true;

  const message = unavailableMessage(unavailable);
  const where = items.length === 1 ? 'this record' : 'these records';

  if (parameters.publishCheck === 'block') {
    // Not awaited: the alert stays until the editor closes it
    void ctx.alert(
      `${message} Replace or remove ${
        unavailable.length === 1 ? 'it' : 'them'
      } in ${where}, then publish again.`,
    );
    return false;
  }

  const choice = await ctx.openConfirm({
    title: `Publish with ${
      unavailable.length === 1
        ? 'an unavailable asset'
        : `${countLabel(unavailable.length, {
            one: 'unavailable asset',
            other: 'unavailable assets',
          })}`
    }?`,
    content: `${message} The website may not be able to show ${
      unavailable.length === 1 ? 'it' : 'them'
    }.`,
    choices: [
      { label: 'Publish anyway', value: 'publish', intent: 'negative' },
    ],
    cancel: { label: 'Cancel', value: 'cancel' },
  });
  return choice === 'publish';
}
