import type { RecordLine } from '../dump/format';
import { parseSchema } from '../schema/schema';
import { line, rawSchema, resource } from '../test/fixtures';
import { Planner } from './plan';

const schema = parseSchema(
  rawSchema([
    {
      id: 'article',
      fields: [
        { apiKey: 'related', type: 'links' },
        { apiKey: 'author', type: 'link', validators: { required: {} } },
        { apiKey: 'cover', type: 'file' },
        { apiKey: 'body', type: 'structured_text' },
        { apiKey: 'sections', type: 'rich_text' },
      ],
    },
    { id: 'author', fields: [{ apiKey: 'best', type: 'link' }] },
    {
      id: 'pair',
      fields: [
        { apiKey: 'must', type: 'link', validators: { required: {} } },
        { apiKey: 'may', type: 'link' },
      ],
    },
    { id: 'page', tree: true, fields: [{ apiKey: 'next', type: 'link' }] },
    { id: 'cta', block: true, fields: [{ apiKey: 'target', type: 'link' }] },
    { id: 'box', block: true, fields: [{ apiKey: 'inside', type: 'rich_text' }] },
    { id: 'home', singleton: true, fields: [{ apiKey: 'boxes', type: 'rich_text' }] },
    {
      id: 'product',
      fields: [
        { apiKey: 'sku', type: 'string', validators: { unique: {} } },
        {
          apiKey: 'slug',
          type: 'slug',
          localized: true,
          validators: { unique: {} },
        },
        { apiKey: 'name', type: 'string' },
      ],
    },
  ]),
);

function plan(lines: RecordLine[], uploads: string[] = []) {
  const planner = new Planner(schema, new Set(uploads));
  lines.forEach((entry, index) => {
    planner.add(entry, [0, index, index]);
  });
  const result = planner.finish();
  return {
    ...result,
    order: result.records.map((record) => record.id),
    of: (id: string) => {
      const record = result.records.find((r) => r.id === id);
      if (!record) throw new Error(`No record ${id}`);
      return record;
    },
  };
}

const block = (id: string) => resource(id, 'cta', { target: null });

const at = (day: number) => ({
  meta: { created_at: `2024-01-${String(day).padStart(2, '0')}T00:00:00Z` },
});

describe('Planner', () => {
  it('creates a record after the records it links to', () => {
    const result = plan([
      line('a1', 'article', { author: 'w1', related: ['a2'] }),
      line('a2', 'article', { author: 'w1' }),
      line('w1', 'author', {}),
    ]);
    expect(result.problems).toEqual([]);
    expect(result.order).toEqual(['w1', 'a2', 'a1']);
    expect(result.of('a1').waitsFor.sort()).toEqual(['a2', 'w1']);
    expect(result.of('a1').deferred).toEqual([]);
  });

  it('follows links inside blocks and Structured Text', () => {
    const block = {
      id: 'b1',
      type: 'item',
      attributes: { target: 'w1' },
      relationships: { item_type: { data: { type: 'item_type', id: 'cta' } } },
    };
    const result = plan([
      line('a1', 'article', {
        author: 'w2',
        sections: [block],
        body: {
          schema: 'dast',
          document: {
            type: 'root',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'inlineItem', item: 'a2' }],
              },
            ],
          },
        },
      }),
      line('a2', 'article', { author: 'w2' }),
      line('w1', 'author', {}),
      line('w2', 'author', {}),
    ]);
    expect(result.of('a1').waitsFor.sort()).toEqual(['a2', 'w1', 'w2']);
  });

  it('breaks a loop of links by leaving the older record’s link for later', () => {
    const result = plan([
      line('a1', 'article', { author: 'w1', related: ['a2'] }, at(2)),
      line('a2', 'article', { author: 'w1', related: ['a1'] }, at(1)),
      line('w1', 'author', {}),
    ]);
    expect(result.problems).toEqual([]);
    expect(result.order).toEqual(['w1', 'a2', 'a1']);
    expect(result.of('a2').deferred).toEqual(['related']);
    expect(result.of('a2').waitsFor).toEqual(['w1']);
    expect(result.of('a1').deferred).toEqual([]);
  });

  it('keeps a required link in a loop and defers the optional one', () => {
    const result = plan([
      line('p1', 'pair', { must: 'p2' }, at(1)),
      line('p2', 'pair', { must: 'p3', may: 'p1' }, at(2)),
      line('p3', 'pair', { must: 'p3x', may: 'p2' }, at(3)),
      line('p3x', 'pair', { may: 'p3' }, at(4)),
    ]);
    expect(result.problems).toEqual([]);
    expect(result.order).toEqual(['p3x', 'p3', 'p2', 'p1']);
    expect(result.of('p3x').deferred).toEqual(['may']);
    expect(result.of('p1').deferred).toEqual([]);
  });

  it('reports a loop of required links', () => {
    const result = plan([
      line('p1', 'pair', { must: 'p2' }),
      line('p2', 'pair', { must: 'p1' }),
    ]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0].message).toMatch(/^2 records link to each other/);
  });

  it('defers a record’s link to itself', () => {
    const result = plan([line('w1', 'author', { best: 'w1' })]);
    expect(result.problems).toEqual([]);
    expect(result.of('w1').deferred).toEqual(['best']);
    expect(result.of('w1').waitsFor).toEqual([]);
  });

  it('creates tree records after their parent and the sibling before', () => {
    const result = plan([
      line('c2', 'page', { parent_id: 'root', position: 2 }),
      line('c1', 'page', { parent_id: 'root', position: 1, next: 'c2' }),
      line('root', 'page', { parent_id: null, position: 1 }),
    ]);
    expect(result.problems).toEqual([]);
    expect(result.order).toEqual(['root', 'c1', 'c2']);
    expect(result.of('c2').waitsFor.sort()).toEqual(['c1', 'root']);
    // c1 links to c2, which has to come after it: the link waits.
    expect(result.of('c1').deferred).toEqual(['next']);
  });

  it('orders by the published version and checks the current one too', () => {
    const result = plan([
      line(
        'a1',
        'article',
        { author: 'w1', related: ['gone'] },
        { status: 'updated', published: { author: 'w1' } },
      ),
      line('w1', 'author', {}),
    ]);
    expect(result.of('a1').waitsFor).toEqual(['w1']);
    expect(result.problems.map((p) => p.message)).toEqual([
      '1 record links to a record the dump does not contain.',
    ]);
  });

  it('reports missing assets, invalid records and unknown models', () => {
    const result = plan(
      [
        line('a1', 'article', { author: 'w1', cover: { upload_id: 'u9' } }),
        line('w1', 'author', {}, { meta: { is_published_version_valid: false } }),
        line('x1', 'nope', {}),
      ],
      ['u1'],
    );
    expect(result.problems.map((p) => [p.count, p.examples])).toEqual([
      [1, ['a1']],
      [1, ['w1']],
      [1, ['x1']],
    ]);
  });

  it('counts states, numeric IDs and schedules', () => {
    const result = plan([
      line('101', 'author', {}, { status: 'draft' }),
      line(
        'w2',
        'author',
        {},
        { meta: { publication_scheduled_at: '2030-01-01T00:00:00Z' } },
      ),
      // One block in both versions, one only in the unpublished changes.
      line(
        'a1',
        'article',
        { author: 'w2', sections: [block('7'), block('8'), block('kept')] },
        {
          status: 'updated',
          published: { author: 'w2', sections: [block('7'), block('kept')] },
        },
      ),
    ]);
    expect(result.counts).toEqual({
      draft: 1,
      updated: 1,
      published: 1,
      legacyIds: 3,
      schedules: 1,
    });
  });

  it('refuses a value two records share in a field that must be unique', () => {
    const result = plan([
      line('p1', 'product', { sku: 'A', slug: { en: 'one', it: 'uno' }, name: 'Same' }),
      // Another locale's slug and a field without the rule can repeat.
      line('p2', 'product', { sku: 'B', slug: { en: 'two', it: 'one' }, name: 'Same' }),
      line('p3', 'product', { sku: 'A', slug: { en: 'three' } }),
      line('p4', 'product', { sku: '', slug: { en: 'two' } }),
      line('p5', 'product', { sku: '', slug: { en: null } }, { status: 'draft' }),
      // Its published version, which it is created from, has p2's value.
      line(
        'p6',
        'product',
        { sku: 'F', slug: {} },
        { status: 'updated', published: { sku: 'B', slug: {} } },
      ),
    ]);
    expect(result.problems).toEqual([
      expect.objectContaining({ count: 3, examples: ['p3', 'p4', 'p6'] }),
    ]);
    expect(result.problems[0].message).toMatch(
      /^3 records have, in a field that must be unique, a value another record has too/,
    );
  });

  it('refuses a second record of a single-instance model', () => {
    const { problems } = plan([
      line('h1', 'home', { boxes: [] }),
      line('h2', 'home', { boxes: [] }),
      line('h3', 'home', { boxes: [] }),
    ]);
    expect(problems).toEqual([
      expect.objectContaining({ count: 2, examples: ['h2', 'h3'] }),
    ]);
    expect(problems[0].message).toMatch(/single-instance model/);
  });

  it('finds the record with the most blocks and the deepest nesting', () => {
    const box = (id: string, inside: unknown[] = []) =>
      resource(id, 'box', { inside });
    const { largest } = plan([
      line('wide', 'home', {
        boxes: ['b1', 'b2', 'b3', 'b8', 'b9'].map((id) => box(id)),
      }),
      line('deep', 'article', {
        sections: [box('b4', [box('b5', [box('b6')])])],
        body: {
          schema: 'dast',
          document: {
            type: 'root',
            children: [{ type: 'block', item: resource('b7', 'cta', {}) }],
          },
        },
      }),
    ]);
    expect(largest).toEqual({
      blocks: 5,
      blocksIn: 'wide',
      depth: 3,
      depthIn: 'deep',
    });
  });

  it('refuses a published record that links to a draft', () => {
    const result = plan([
      line('a1', 'article', { author: 'w1', related: ['a2'] }),
      line('a2', 'article', { author: 'w1' }, { status: 'draft' }),
      // Unpublished changes may link to a draft: only what is published counts.
      line(
        'a3',
        'article',
        { author: 'w1', related: ['a2'] },
        { status: 'updated', published: { author: 'w1' } },
      ),
      line('w1', 'author', {}),
    ]);
    expect(result.problems).toEqual([
      expect.objectContaining({ count: 1, examples: ['a1'] }),
    ]);
    expect(result.problems[0].message).toMatch(/^1 record is published and links to a record that is not/);
  });
});
