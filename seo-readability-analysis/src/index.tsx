import { connect, type FieldAppearanceChange } from 'datocms-plugin-sdk';
import type { Parameters } from './types';
import { mount } from './utils/mount';
import 'datocms-react-ui/styles.css';

// The screens load on demand (see utils/mount.ts). The field editor starts
// the Yoast worker as soon as its code loads: kept out of this file, the
// worker starts in the frame of a field, and not in the hidden frame that the
// CMS opens at every load to run the hooks below.

const initialHeight = 200;

connect({
  async onBoot(ctx) {
    if (
      ctx.plugin.attributes.parameters
        .setSeoReadabilityAnalysisFieldExtensionId ||
      !ctx.currentRole.meta.final_permissions.can_edit_schema
    ) {
      return;
    }

    const fields = await ctx.loadFieldsUsingPlugin();

    await Promise.all(
      fields.map(async (field) => {
        const { appearance } = field.attributes;
        const changes: FieldAppearanceChange[] = [];

        if (appearance.editor === ctx.plugin.id) {
          changes.push({
            operation: 'updateEditor',
            newFieldExtensionId: 'seoReadabilityAnalysis',
          });
        }

        if (changes.length > 0) {
          await ctx.updateFieldAppearance(field.id, changes);
        }
      }),
    );

    await ctx.updatePluginParameters({
      ...ctx.plugin.attributes.parameters,
      setSeoReadabilityAnalysisFieldExtensionId: true,
    });
  },
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
  manualFieldExtensions() {
    return [
      {
        name: 'SEO/Readability Analysis',
        id: 'seoReadabilityAnalysis',
        fieldTypes: ['json'],
        type: 'editor',
        initialHeight,
      },
    ];
  },
  overrideFieldExtensions(field, { plugin }) {
    const parameters = plugin.attributes.parameters as Parameters;

    if (
      'autoApplyToFieldsWithApiKey' in parameters &&
      parameters.autoApplyToFieldsWithApiKey &&
      field.attributes.api_key === parameters.autoApplyToFieldsWithApiKey &&
      field.attributes.field_type === 'json'
    ) {
      return {
        editor: {
          id: 'seoReadabilityAnalysis',
          initialHeight,
        },
      };
    }
  },
  renderFieldExtension(_id, ctx) {
    mount(import('./entrypoints/FieldExtension'), ctx);
  },
});
