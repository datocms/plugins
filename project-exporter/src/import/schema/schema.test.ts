import { type ModelSpec, rawSchema } from '../test/fixtures';
import { parseSchema, schemaDifferences, schemaFingerprint } from './schema';

const models = (): ModelSpec[] => [
  {
    id: 'article',
    fields: [
      { apiKey: 'title', type: 'string', validators: { required: {} } },
      {
        apiKey: 'author',
        type: 'link',
        validators: { item_item_type: { item_types: ['a', 'b'] } },
      },
    ],
  },
  { id: 'quote', block: true, fields: [{ apiKey: 'text', type: 'text' }] },
];
const workflows = [
  { id: 'wf', stages: [{ id: 'draft', initial: true }, { id: 'done' }] },
];
const base = () => parseSchema(rawSchema(models(), ['en', 'it'], workflows));

describe('schemaDifferences', () => {
  it('finds none between a schema and its copy, whatever the list order', async () => {
    const copy = models();
    copy[0].fields[1].validators = { item_item_type: { item_types: ['b', 'a'] } };
    const other = parseSchema(rawSchema(copy.reverse(), ['en', 'it'], workflows));
    expect(schemaDifferences(base(), other)).toEqual([]);
    expect(await schemaFingerprint(other)).toBe(await schemaFingerprint(base()));
  });

  it('names what differs', async () => {
    const changed = models();
    changed[0].fields[0].validators = {};
    changed[0].fields.pop();
    changed[0].fields.push({ apiKey: 'extra', type: 'string' });
    changed[1].fields[0].type = 'string';
    changed.push({ id: 'page', fields: [] });
    const other = parseSchema(rawSchema(changed, ['it', 'en'], []));
    expect(schemaDifferences(base(), other)).toEqual([
      'The locales are in a different order: the dump has en, it and this project has it, en.',
      'Model “article”: the field “title” differs in its validations.',
      'Model “article”: the field “author” is missing from this project.',
      'Model “article”: this project has a field “extra” that the dump lacks.',
      'Block “quote”: the field “text” differs in its type.',
      'This project has a model “page” that the dump lacks.',
      'The workflow wf is missing from this project or has different stages.',
    ]);
    expect(await schemaFingerprint(other)).not.toBe(await schemaFingerprint(base()));
  });
});
