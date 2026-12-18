import { connect } from 'datocms-plugin-sdk';
import 'datocms-react-ui/styles.css';
import './frame.css';
import { FIELD_EXTENSION_ID, PICKER_MODAL_ID } from './constants';
import ConfigScreen from './entrypoints/ConfigScreen';
import FieldConfigScreen from './entrypoints/FieldConfigScreen';
import FieldExtension from './entrypoints/FieldExtension';
import { fieldParameterErrors } from './lib/parameters';
import { checkBeforePublish } from './lib/publishCheck';
import { render } from './utils/render';

connect({
  renderConfigScreen(ctx) {
    render(<ConfigScreen ctx={ctx} />);
  },

  manualFieldExtensions() {
    return [
      {
        id: FIELD_EXTENSION_ID,
        name: 'Bynder',
        type: 'editor',
        fieldTypes: ['json'],
        configurable: { initialHeight: 260 },
      },
    ];
  },

  validateManualFieldExtensionParameters(_fieldExtensionId, parameters) {
    return fieldParameterErrors(parameters);
  },

  renderManualFieldExtensionConfigScreen(fieldExtensionId, ctx) {
    switch (fieldExtensionId) {
      case FIELD_EXTENSION_ID:
        render(<FieldConfigScreen ctx={ctx} />);
        break;
    }
  },

  renderFieldExtension(fieldExtensionId, ctx) {
    switch (fieldExtensionId) {
      case FIELD_EXTENSION_ID:
        render(<FieldExtension ctx={ctx} />);
        break;
    }
  },

  renderModal(modalId, ctx) {
    switch (modalId) {
      case PICKER_MODAL_ID:
        // Bynder's Compact View is most of the plugin's weight: only the
        // picker's frame loads it
        void import('./entrypoints/PickerModal').then(
          ({ default: PickerModal }) => render(<PickerModal ctx={ctx} />),
        );
        break;
    }
  },

  onBeforeItemsPublish(items, ctx) {
    return checkBeforePublish(items, ctx);
  },
});
