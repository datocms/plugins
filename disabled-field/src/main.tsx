import {
  connect,
  type FieldAppearanceChange,
  type OnBootCtx,
  type RenderFieldExtensionCtx,
} from 'datocms-plugin-sdk';

// The plugin draws nothing, so it loads no stylesheet and no UI code: a
// record form opens one frame per field that has the addon.

const FIELD_EXTENSION_ID = 'disableField';

connect({
  async onBoot(ctx: OnBootCtx) {
    if (ctx.plugin.attributes.parameters?.migratedFromLegacyPlugin) {
      return;
    }

    if (!ctx.currentRole.meta.final_permissions.can_edit_schema) {
      return;
    }

    const fields = await ctx.loadFieldsUsingPlugin();

    const someUpgraded = (
      await Promise.all(
        fields.map(async (field) => {
          const { appearance } = field.attributes;

          const changes: FieldAppearanceChange[] = [];

          appearance.addons.forEach((addon, index) => {
            if (addon.field_extension === FIELD_EXTENSION_ID) {
              return;
            }

            changes.push({
              operation: 'updateAddon',
              index,
              newFieldExtensionId: FIELD_EXTENSION_ID,
            });
          });

          if (changes.length === 0) {
            return false;
          }

          await ctx.updateFieldAppearance(field.id, changes);
        }),
      )
    ).some((x) => x);

    ctx.updatePluginParameters({
      ...ctx.plugin.attributes.parameters,
      migratedFromLegacyPlugin: true,
    });

    if (someUpgraded) {
      ctx.notice('Disabled field settings upgraded.');
    }
  },
  manualFieldExtensions() {
    return [
      {
        id: FIELD_EXTENSION_ID,
        name: 'Disabled field',
        type: 'addon',
        fieldTypes: 'all',
        initialHeight: 0,
      },
    ];
  },
  renderFieldExtension(fieldExtensionId: string, ctx: RenderFieldExtensionCtx) {
    if (fieldExtensionId === FIELD_EXTENSION_ID) {
      ctx.disableField(ctx.fieldPath, true);
    }
  },
});
