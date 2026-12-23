import { connect } from 'datocms-plugin-sdk';
import 'datocms-react-ui/styles.css';
import Canvas from 'datocms-react-ui/Canvas';
import { FIELD_EXTENSION_ID } from './constants';
import ConfigScreen from './entrypoints/ConfigScreen';
import FieldConfigScreen from './entrypoints/FieldConfigScreen';
import MediaLayoutsField from './entrypoints/MediaLayoutsField';
import {
  isValidGlobalParams,
  normalizeGlobalParams,
} from './utils/fieldParams';
import { render } from './utils/render';

function validateFieldExtensionParameters(
  parameters: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (parameters.mode !== 'single' && parameters.mode !== 'multiple') {
    errors.mode = 'Pick how many images the field takes';
  }

  if (
    parameters.formats !== undefined &&
    (!Array.isArray(parameters.formats) ||
      parameters.formats.some((name) => typeof name !== 'string'))
  ) {
    errors.formats = 'Pick formats from the list';
  }

  return errors;
}

connect({
  // An installation from before 4.0 has default sizes and width presets:
  // it gets the default formats, once, by a user who can change the schema
  async onBoot(ctx) {
    if (!ctx.currentRole.meta.final_permissions.can_edit_schema) {
      return;
    }

    if (isValidGlobalParams(ctx.plugin.attributes.parameters)) {
      return;
    }

    await ctx.updatePluginParameters(
      normalizeGlobalParams(ctx.plugin.attributes.parameters),
    );
  },

  renderConfigScreen(ctx) {
    render(
      <Canvas ctx={ctx}>
        <ConfigScreen ctx={ctx} />
      </Canvas>,
    );
  },

  manualFieldExtensions() {
    return [
      {
        id: FIELD_EXTENSION_ID,
        name: 'Media layouts',
        type: 'editor',
        fieldTypes: ['json'],
        configurable: true,
      },
    ];
  },

  renderManualFieldExtensionConfigScreen(fieldExtensionId, ctx) {
    if (fieldExtensionId === FIELD_EXTENSION_ID) {
      render(
        <Canvas ctx={ctx}>
          <FieldConfigScreen ctx={ctx} />
        </Canvas>,
      );
    }
  },

  validateManualFieldExtensionParameters(fieldExtensionId, parameters) {
    if (fieldExtensionId === FIELD_EXTENSION_ID) {
      return validateFieldExtensionParameters(
        parameters as Record<string, unknown>,
      );
    }
    return {};
  },

  renderFieldExtension(fieldExtensionId, ctx) {
    if (fieldExtensionId === FIELD_EXTENSION_ID) {
      render(
        <Canvas ctx={ctx}>
          <MediaLayoutsField ctx={ctx} />
        </Canvas>,
      );
    }
  },
});
