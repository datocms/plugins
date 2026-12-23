import { parseSchema } from '../schema/schema';
import { rawSchema, resource } from '../test/fixtures';
import {
  emptyValue,
  leavesDefaultEmpty,
  mapAttributes,
  mustHaveValue,
} from './fields';

const schema = parseSchema(
  rawSchema([
    {
      id: 'page',
      fields: [
        { apiKey: 'title', type: 'string', localized: true },
        { apiKey: 'parent', type: 'link' },
        { apiKey: 'related', type: 'links', validators: { size: { min: 1 } } },
        { apiKey: 'cover', type: 'file', localized: true },
        { apiKey: 'photos', type: 'gallery' },
        { apiKey: 'seo', type: 'seo' },
        { apiKey: 'hero', type: 'single_block' },
        { apiKey: 'sections', type: 'rich_text' },
        { apiKey: 'body', type: 'structured_text' },
      ],
    },
    {
      id: 'card',
      block: true,
      fields: [
        { apiKey: 'image', type: 'file' },
        { apiKey: 'link', type: 'link' },
        { apiKey: 'children', type: 'rich_text' },
      ],
    },
  ]),
);
const page = schema.models.get('page');
if (!page) throw new Error('No page model');
const card = (id: string, attributes = {}) => ({
  ...resource(id, 'card', attributes),
  meta: { created_at: 'x' },
});

describe('mapAttributes', () => {
  it('passes every ID through the visitor, at any depth', () => {
    const mapped = mapAttributes(
      schema,
      page,
      {
        title: { en: 'Hello' },
        parent: '10',
        related: ['11', 'abc'],
        cover: { en: { upload_id: '20', alt: 'A' }, it: null },
        photos: [{ upload_id: '21' }],
        seo: { title: 'T', image: '22' },
        hero: card('30', { image: { upload_id: '23' } }),
        sections: [card('31', { link: '12', children: [card('32')] })],
        body: {
          schema: 'dast',
          document: {
            type: 'root',
            children: [
              {
                type: 'paragraph',
                children: [
                  { type: 'itemLink', item: '13', children: [] },
                  { type: 'inlineItem', item: '14' },
                  { type: 'inlineBlock', item: card('33') },
                ],
              },
              { type: 'block', item: card('34', { link: '15' }) },
            ],
          },
        },
        position: 3,
      },
      {
        record: (id) => `r${id}`,
        block: (id) => `b${id}`,
        upload: (id) => `u${id}`,
      },
    );
    const block = (id: string, attributes = {}) => ({
      type: 'item',
      id,
      attributes,
      relationships: { item_type: { data: { type: 'item_type', id: 'card' } } },
    });
    expect(mapped).toEqual({
      title: { en: 'Hello' },
      parent: 'r10',
      related: ['r11', 'rabc'],
      cover: { en: { upload_id: 'u20', alt: 'A' }, it: null },
      photos: [{ upload_id: 'u21' }],
      seo: { title: 'T', image: 'u22' },
      hero: block('b30', { image: { upload_id: 'u23' } }),
      sections: [block('b31', { link: 'r12', children: [block('b32')] })],
      body: {
        schema: 'dast',
        document: {
          type: 'root',
          children: [
            {
              type: 'paragraph',
              children: [
                { type: 'itemLink', item: 'r13', children: [] },
                { type: 'inlineItem', item: 'r14' },
                { type: 'inlineBlock', item: block('b33') },
              ],
            },
            { type: 'block', item: block('b34', { link: 'r15' }) },
          ],
        },
      },
    });
  });

  it('tells how deep each block is nested', () => {
    const depths: Record<string, number> = {};
    mapAttributes(
      schema,
      page,
      {
        hero: card('30'),
        sections: [card('31', { children: [card('32', { children: [card('33')] })] })],
        body: {
          schema: 'dast',
          document: {
            type: 'root',
            children: [{ type: 'block', item: card('34', { children: [card('35')] }) }],
          },
        },
      },
      {
        record: String,
        upload: String,
        block: (id, depth) => {
          depths[id] = depth;
          return id;
        },
      },
    );
    expect(depths).toEqual({ 30: 1, 31: 1, 32: 2, 33: 3, 34: 1, 35: 2 });
  });

  it('refuses a block stored as an ID only', () => {
    const same = { record: String, block: String, upload: String };
    expect(() => mapAttributes(schema, page, { sections: ['b1'] }, same)).toThrow(
      /stored as an ID only/,
    );
  });
});

describe('emptyValue and mustHaveValue', () => {
  const field = (apiKey: string) => {
    const found = page.fields.find((f) => f.apiKey === apiKey);
    if (!found) throw new Error(apiKey);
    return found;
  };
  it('empties a field per locale, with a list for list fields', () => {
    expect(emptyValue(field('parent'), 'x')).toBeNull();
    expect(emptyValue(field('related'), ['x'])).toEqual([]);
    expect(emptyValue(field('cover'), { en: {}, it: null })).toEqual({
      en: null,
      it: null,
    });
  });
  it('knows which fields the API wants filled', () => {
    expect(mustHaveValue(field('related'))).toBe(true);
    expect(mustHaveValue(field('parent'))).toBe(false);
  });
});

describe('leavesDefaultEmpty', () => {
  const withDefaults = parseSchema(
    rawSchema([
      {
        id: 'post',
        fields: [
          { apiKey: 'views', type: 'integer', defaultValue: 7 },
          { apiKey: 'plain', type: 'integer' },
          { apiKey: 'shown', type: 'boolean', defaultValue: false },
          {
            apiKey: 'greeting',
            type: 'string',
            localized: true,
            defaultValue: { en: 'Hello', it: null },
          },
          { apiKey: 'hero', type: 'single_block' },
          { apiKey: 'sections', type: 'rich_text' },
          { apiKey: 'body', type: 'structured_text' },
        ],
      },
      {
        id: 'tile',
        block: true,
        fields: [
          { apiKey: 'rating', type: 'integer', defaultValue: 5 },
          { apiKey: 'inner', type: 'rich_text' },
        ],
      },
    ]),
  );
  const post = withDefaults.models.get('post');
  if (!post) throw new Error('No post model');
  const tile = (attributes = {}) => resource('b', 'tile', attributes);
  const empty = (attributes: Record<string, unknown>, where?: 'blocks') =>
    leavesDefaultEmpty(withDefaults, post, attributes, where);

  it('finds an empty field that has a default value', () => {
    expect(empty({ views: null })).toBe(true);
    expect(empty({ views: 0, plain: null })).toBe(false);
    // The API never applies a default value of false.
    expect(empty({ shown: null })).toBe(false);
    // Only the locales the record has, and only those with a default.
    expect(empty({ greeting: { en: null } })).toBe(true);
    expect(empty({ greeting: { en: '', it: null } })).toBe(false);
    expect(empty({})).toBe(false);
  });

  it('looks into blocks at any depth', () => {
    expect(empty({ hero: tile({ rating: null }) })).toBe(true);
    expect(empty({ hero: tile({ rating: 3 }) })).toBe(false);
    expect(
      empty({ sections: [tile({ rating: 1, inner: [tile({ rating: null })] })] }),
    ).toBe(true);
    const text = (type: string) => ({
      schema: 'dast',
      document: {
        type: 'root',
        children: [
          type === 'block'
            ? { type, item: tile({ rating: null }) }
            : {
                type: 'paragraph',
                children: [{ type, item: tile({ rating: null }) }],
              },
        ],
      },
    });
    expect(empty({ body: text('block') })).toBe(true);
    expect(empty({ body: text('inlineBlock') })).toBe(true);
  });

  it('counts only the fields of blocks for an update', () => {
    expect(empty({ views: null }, 'blocks')).toBe(false);
    expect(empty({ views: null, hero: tile({ rating: null }) }, 'blocks')).toBe(
      true,
    );
  });
});
