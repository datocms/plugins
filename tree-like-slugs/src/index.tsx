/**
 * Tree-like Slugs Plugin
 *
 * Propagates hierarchical slugs through parent-child record relationships.
 * When a parent record's slug changes, all descendants automatically inherit
 * the updated path prefix.
 *
 * This file runs in the hidden frame that the CMS loads on every page, and in
 * one more frame per slug field that has the add-on. It holds the hooks only:
 * the settings screen, and the code that updates the descendants through the
 * API, are loaded when they are needed.
 */
import { connect, type OnBeforeItemUpsertCtx } from 'datocms-plugin-sdk';
import { mount } from './utils/mount';

/**
 * Tells whether a save can be let through without asking the API which
 * fields use this plugin. The CMS doesn't cache that request and the save
 * waits for it, while the plugin only acts on slug fields of the record's
 * own model. The attributes of a save are the fields that changed, and the
 * CMS already holds the fields of the model being saved: when every
 * attribute is a field of that model and none is a slug, there is nothing to
 * pass down. An attribute that can't be matched to a loaded field goes
 * through the full check.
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
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
  /** Registers the field addon for slug fields */
  manualFieldExtensions() {
    return [
      {
        id: 'treeLikeSlugs',
        name: 'Tree-like slugs',
        type: 'addon',
        fieldTypes: ['slug'],
      },
    ];
  },
  renderFieldExtension() {
    // The add-on draws nothing: it only marks the slug fields that the save
    // hook works on. Its frame stays empty, at the height that the CMS gives
    // it, so a record form loads no React or UI kit for it.
  },
  /**
   * Hook triggered before a record is saved.
   * If a slug field using this plugin was modified, the change is propagated
   * to all descendant records. If that fails, the save is blocked.
   */
  async onBeforeItemUpsert(createOrUpdateItemPayload, ctx) {
    // New records have no ID and no children yet
    const recordId = createOrUpdateItemPayload.data.id;
    const attributes = createOrUpdateItemPayload.data.attributes ?? {};
    if (ctx.plugin.attributes.parameters?.onPublish || !recordId) {
      return true;
    }

    const itemTypeId =
      createOrUpdateItemPayload.data.relationships?.item_type?.data.id;

    if (savesNoSlugField(itemTypeId, attributes, ctx.fields)) {
      return true;
    }

    // A slug field of another model can share its API key with a field of
    // this record: it has nothing to pass down here
    const slugFields = (await ctx.loadFieldsUsingPlugin()).filter(
      (field) =>
        field.attributes.field_type === 'slug' &&
        field.attributes.api_key in attributes &&
        (!itemTypeId || field.relationships.item_type.data.id === itemTypeId),
    );
    if (slugFields.length === 0) {
      return true;
    }

    if (!ctx.currentUserAccessToken) {
      await ctx.alert(
        'This user does not have permission to run this plugin. It needs the currentUserAccessToken.',
      );
      return false;
    }

    try {
      const { default: propagateSlugChanges } = await import(
        './utils/propagateSlugChanges'
      );
      await propagateSlugChanges(
        {
          apiToken: ctx.currentUserAccessToken,
          environment: ctx.environment,
          baseUrl: ctx.cmaBaseUrl,
        },
        recordId,
        attributes,
        slugFields,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      await ctx.alert(
        `The record was not saved because its child slugs could not be updated: ${message}`,
      );
      return false;
    }

    return true;
  },
});
