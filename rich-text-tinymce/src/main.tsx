import { connect, type OnBootCtx } from 'datocms-plugin-sdk';
import { mount } from './utils/mount';
import 'datocms-react-ui/styles.css';
import './frame.css';

// The editor loads on demand (see utils/mount.ts): TinyMCE stays out of the
// hidden frame that the CMS opens at every load to run the hooks below.

connect({
  async onBoot(ctx: OnBootCtx) {
    if (
      !ctx.currentRole.meta.final_permissions.can_edit_schema ||
      ctx.plugin.attributes.parameters.migratedFromLegacyPlugin
    ) {
      return;
    }

    const fields = await ctx.loadFieldsUsingPlugin();

    await Promise.all(
      fields.map(async (field) => {
        if (field.attributes.appearance.editor === ctx.plugin.id) {
          await ctx.updateFieldAppearance(field.id, [
            {
              operation: 'updateEditor',
              newFieldExtensionId: 'tinymce',
            },
          ]);
        }
      }),
    );

    await ctx.updatePluginParameters({
      ...ctx.plugin.attributes.parameters,
      migratedFromLegacyPlugin: true,
    });

    ctx.notice('TinyMCE editor upgraded.');
  },
  manualFieldExtensions() {
    return [
      {
        id: 'tinymce',
        name: 'TinyMCE',
        type: 'editor',
        fieldTypes: ['text'],
      },
    ];
  },
  renderFieldExtension(_id, ctx) {
    mount(import('./entrypoints/FieldExtension'), ctx);
  },
});
