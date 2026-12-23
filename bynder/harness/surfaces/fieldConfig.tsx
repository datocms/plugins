import FieldConfigScreen from '../../src/entrypoints/FieldConfigScreen';
import { fieldParameterErrors } from '../../src/lib/parameters';
import { defineSurface } from '../surface';

/** The field settings (renderManualFieldExtensionConfigScreen) */
export default defineSurface({
  id: 'fieldConfig',
  title: 'Field settings',
  kind: 'fieldConfig',
  validate: (parameters) => fieldParameterErrors(parameters),
  states: {
    new: { description: 'A new field: the defaults are written once.' },
    'images-multiple': {
      fieldParameters: {
        paramsVersion: '1',
        cardinality: 'multiple',
        assetTypes: ['image'],
      },
      description: 'Several images.',
    },
    'not-json': {
      fieldType: 'string',
      description: 'The editor on a field that is not JSON.',
    },
  },
  render: (ctx) => <FieldConfigScreen ctx={ctx()} />,
});
