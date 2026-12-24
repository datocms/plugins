import { connect } from 'datocms-plugin-sdk';
import { mount } from './utils/mount';

connect({
  renderConfigScreen(ctx) {
    mount(import('./entrypoints/ConfigScreen'), ctx);
  },
  manualFieldExtensions() {
    return [
      {
        id: 'localeAwareSlug',
        name: 'Locale-aware slug',
        type: 'editor',
        fieldTypes: ['slug'],
        configurable: true,
        // The height of the input, so that the form doesn't move on load
        initialHeight: 42,
      },
    ];
  },
  renderManualFieldExtensionConfigScreen(_fieldExtensionId, ctx) {
    mount(import('./entrypoints/FieldConfig'), ctx);
  },
  renderFieldExtension(_fieldExtensionId, ctx) {
    mount(import('./entrypoints/SlugEditor'), ctx);
  },
});
