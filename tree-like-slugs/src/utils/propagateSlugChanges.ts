import {
  ApiError,
  buildClient,
  type Client,
} from '@datocms/cma-client-browser';
import type { OnBeforeItemUpsertCtx } from 'datocms-plugin-sdk';
import updateAllChildrenSlugs, {
  type SlugValue,
} from './updateAllChildrenSlugs';

export type PluginField = Awaited<
  ReturnType<OnBeforeItemUpsertCtx['loadFieldsUsingPlugin']>
>[number];

type ClientConfig = {
  apiToken: string;
  environment: string;
  baseUrl: string;
};

function sameSlug(current: unknown, incoming: unknown): boolean {
  if (typeof incoming !== 'object' || incoming === null) {
    return current === incoming;
  }
  if (typeof current !== 'object' || current === null) return false;
  return Object.entries(incoming).every(
    ([locale, value]) => (current as Record<string, unknown>)[locale] === value,
  );
}

/**
 * Passes the changed slugs of a record down to its descendants. It is the
 * only part of the plugin that talks to the API, so the save hook loads this
 * file, and the API client with it, only for a save that changes a slug.
 */
export default async function propagateSlugChanges(
  clientConfig: ClientConfig,
  recordId: string,
  attributes: Record<string, unknown>,
  slugFields: PluginField[],
) {
  const client: Client = buildClient(clientConfig);

  let record: Awaited<ReturnType<Client['items']['find']>>;
  try {
    record = await client.items.find(recordId, { version: 'current' });
  } catch (error) {
    // A record with a preallocated ID that is being created has no children
    if (error instanceof ApiError && error.response.status === 404) return;
    throw error;
  }

  for (const field of slugFields) {
    const key = field.attributes.api_key;
    if (
      field.relationships.item_type.data.id !== record.item_type.id ||
      sameSlug(record[key], attributes[key])
    ) {
      continue;
    }
    // biome-ignore lint/performance/noAwaitInLoops: fields are propagated one at a time
    await updateAllChildrenSlugs(
      client,
      record.item_type.id,
      recordId,
      key,
      attributes[key] as SlugValue,
    );
  }
}
