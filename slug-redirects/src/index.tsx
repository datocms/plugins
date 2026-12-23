import { connect, type OnBeforeItemUpsertCtx } from 'datocms-plugin-sdk';
import { mount } from './utils/mount';
import updateSlugRedirects from './utils/updateSlugRedirects';

/**
 * This file runs in the hidden frame that the CMS loads on every page, and in
 * one more frame per slug field that has the add-on. It holds the hooks only:
 * the settings screen and the API client are loaded when they are needed.
 */

type ClientCtx = Pick<
  OnBeforeItemUpsertCtx,
  'currentUserAccessToken' | 'environment' | 'cmaBaseUrl'
>;

async function buildCmaClient(ctx: ClientCtx) {
  const { buildClient } = await import('@datocms/cma-client-browser');

  return buildClient({
    apiToken: ctx.currentUserAccessToken as string,
    environment: ctx.environment,
    baseUrl: ctx.cmaBaseUrl,
  });
}

type CmaClient = Awaited<ReturnType<typeof buildCmaClient>>;

/** The published version of a record, or `null` when it was never published */
async function findPublishedRecord(client: CmaClient, recordId: string) {
  try {
    return await client.items.find(recordId, { version: 'published' });
  } catch (error) {
    const { ApiError } = await import('@datocms/cma-client-browser');

    if (error instanceof ApiError && error.response.status === 404) {
      return null;
    }

    throw error;
  }
}

/**
 * Tells whether a save can be let through without asking the API which
 * fields use this plugin. The CMS doesn't cache that request and the save
 * waits for it, while the plugin only acts on slug fields. The attributes of
 * a save are the fields that changed, and the CMS already holds the fields
 * of the model being saved: when every attribute is a field of that model
 * and none is a slug, there is nothing to record. An attribute that can't be
 * matched to a loaded field goes through the full check.
 */
function savesNoSlugField(
  itemTypeId: string | undefined,
  attributes: Record<string, unknown>,
  fields: OnBeforeItemUpsertCtx['fields'],
): boolean {
  if (!itemTypeId) {
    return false;
  }

  const fieldTypeByApiKey = new Map<string, string>();

  for (const field of Object.values(fields)) {
    if (field && field.relationships.item_type.data.id === itemTypeId) {
      fieldTypeByApiKey.set(
        field.attributes.api_key,
        field.attributes.field_type,
      );
    }
  }

  return Object.keys(attributes).every((apiKey) => {
    const fieldType = fieldTypeByApiKey.get(apiKey);
    return fieldType !== undefined && fieldType !== 'slug';
  });
}

connect({
  async onBoot(ctx) {
    if (
      !ctx.plugin.attributes.parameters.installed &&
      ctx.currentUserAccessToken
    ) {
      const client = await buildCmaClient(ctx);

      const redirectsModel = await client.itemTypes.create({
        name: '🐌 Slug Redirects',
        api_key: 'slug_redirect',
        singleton: true,
      });

      await client.fields.create('slug_redirect', {
        label: 'redirects',
        field_type: 'json',
        api_key: 'redirects',
      });

      await client.items.create({
        item_type: { type: 'item_type', id: redirectsModel.id },
        redirects: JSON.stringify([]),
      });

      await ctx.updatePluginParameters({ installed: true });
    }
  },
  manualFieldExtensions() {
    return [
      {
        id: 'slugRedirects',
        name: 'Slug redirects',
        type: 'addon',
        fieldTypes: ['slug'],
      },
    ];
  },
  renderFieldExtension() {
    // The add-on draws nothing: it only marks the slug fields that the hooks
    // below work on. Its frame stays empty, at the height that the CMS gives
    // it, so a record form loads no React or UI kit for it.
  },
  async onBeforeItemUpsert(createOrUpdateItemPayload, ctx) {
    if (ctx.plugin.attributes.parameters.onPublish) {
      return true;
    }

    // A record that is being created has no previous slug to redirect from
    if (!createOrUpdateItemPayload.data.id) {
      return true;
    }

    if (
      savesNoSlugField(
        createOrUpdateItemPayload.data.relationships?.item_type?.data.id,
        (createOrUpdateItemPayload.data.attributes ?? {}) as Record<
          string,
          unknown
        >,
        ctx.fields,
      )
    ) {
      return true;
    }

    const fieldUsingThisPlugin: Array<string> = [];
    let urlPrefix = '';

    for (const field of await ctx.loadFieldsUsingPlugin()) {
      fieldUsingThisPlugin.push(field.attributes.api_key);
      const appearanceParams = field.attributes.appearance.parameters as Record<
        string,
        unknown
      >;
      if (typeof appearanceParams.url_prefix === 'string') {
        urlPrefix = appearanceParams.url_prefix;
      }
    }

    if (!fieldUsingThisPlugin) {
      return true;
    }

    const attributes = createOrUpdateItemPayload.data.attributes as Record<
      string,
      unknown
    >;
    const updatedFields = Object.keys(attributes);

    let updatedFieldKey: string | undefined;

    for (const field of fieldUsingThisPlugin) {
      if (updatedFields.includes(field)) {
        updatedFieldKey = field;
        break;
      }
    }

    if (!updatedFieldKey) {
      return true;
    }

    const client = await buildCmaClient(ctx);

    const itemId = createOrUpdateItemPayload.data.id;
    if (!itemId) {
      return true;
    }

    const recordBeforeUpdate = await client.items.find(itemId);

    const oldSlug = recordBeforeUpdate[updatedFieldKey];
    const newSlug = attributes[updatedFieldKey];

    updateSlugRedirects(
      urlPrefix,
      oldSlug as string,
      newSlug as string,
      recordBeforeUpdate.id,
      client,
    );

    return true;
  },

  async onBeforeItemsPublish(publishItemPayload, ctx) {
    if (!ctx.plugin.attributes.parameters.onPublish) {
      return true;
    }

    if (
      savesNoSlugField(
        publishItemPayload[0]?.relationships.item_type.data.id,
        (publishItemPayload[0]?.attributes ?? {}) as Record<string, unknown>,
        ctx.fields,
      )
    ) {
      return true;
    }

    const fieldUsingThisPlugin: Array<string> = [];
    let urlPrefix = '';

    for (const field of await ctx.loadFieldsUsingPlugin()) {
      fieldUsingThisPlugin.push(field.attributes.api_key);
      const appearanceParams = field.attributes.appearance.parameters as Record<
        string,
        unknown
      >;
      if (typeof appearanceParams.url_prefix === 'string') {
        urlPrefix = appearanceParams.url_prefix;
      }
    }

    if (!fieldUsingThisPlugin) {
      return true;
    }

    const publishedAttributes = publishItemPayload[0].attributes as Record<
      string,
      unknown
    >;
    const updatedFields = Object.keys(publishedAttributes);

    let updatedFieldKey: string | undefined;

    for (const field of fieldUsingThisPlugin) {
      if (updatedFields.includes(field)) {
        updatedFieldKey = field;
        break;
      }
    }

    if (!updatedFieldKey) {
      return true;
    }

    const client = await buildCmaClient(ctx);

    // Without a version the API returns the latest draft, which is the record
    // being published: its slug would never differ from the new one
    const publishedRecord = await findPublishedRecord(
      client,
      publishItemPayload[0].id,
    );

    // A record that was never published has no live slug to redirect from
    if (!publishedRecord) {
      return true;
    }

    const oldSlug = publishedRecord[updatedFieldKey];
    const newSlug = publishedAttributes[updatedFieldKey];

    updateSlugRedirects(
      urlPrefix,
      oldSlug as string,
      newSlug as string,
      publishedRecord.id,
      client,
    );

    return true;
  },

  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
});
