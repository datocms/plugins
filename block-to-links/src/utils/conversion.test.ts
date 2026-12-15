import { describe, expect, it } from 'vitest';
import type { Conversion, ConversionProgress } from '../types';
import {
  loadConversion,
  RecordIssuesError,
  runConversion,
  startConversion,
  undoConversion,
} from './conversion';
import { analyzeBlock } from './records';
import { FakeProject } from './testing';

type Json = Record<string, unknown>;

const noProgress = () => {};
const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children });
const span = (value: string) => ({ type: 'span', value });
const text = (...children: unknown[]) => ({
  schema: 'dast',
  document: { type: 'root', children },
});

/**
 * Quotes in every place a block can be: alone, with other blocks, inside
 * another block of two models, in a Structured text as a block and inline, in
 * one locale or in two, in drafts and in published records
 */
function buildProject() {
  const project = new FakeProject();
  project.locales = ['en', 'it'];
  const quote = project.addBlock('quote');
  const note = project.addBlock('note');
  const carousel = project.addBlock('carousel');
  const page = project.addItemType('page');
  const article = project.addItemType('article', { draft_mode_active: false });

  const allow = (validator: string, ...ids: string[]) => ({
    validators: { [validator]: { item_types: ids } },
  });
  project.addField(quote, 'text', 'string');
  project.addField(
    quote,
    'notes',
    'rich_text',
    allow('rich_text_blocks', note),
  );
  project.addField(note, 'text', 'string');
  project.addField(
    carousel,
    'quotes',
    'rich_text',
    allow('rich_text_blocks', quote),
  );
  project.addField(page, 'title', 'string');
  project.addField(page, 'sections', 'rich_text', {
    ...allow('rich_text_blocks', quote, note, carousel),
    localized: true,
  });
  project.addField(
    page,
    'hero',
    'single_block',
    allow('single_block_blocks', quote),
  );
  project.addField(
    page,
    'aside',
    'single_block',
    allow('single_block_blocks', quote, note),
  );
  project.addField(page, 'body', 'structured_text', {
    localized: true,
    validators: {
      structured_text_blocks: { item_types: [quote, carousel] },
      structured_text_inline_blocks: { item_types: [quote] },
      structured_text_links: { item_types: [] },
    },
  });
  project.addField(
    article,
    'sections',
    'rich_text',
    allow('rich_text_blocks', carousel),
  );

  const aNote = (value: string) => project.block(note, { text: value });
  const aQuote = (value: string) =>
    project.block(quote, { text: value, notes: [aNote(`note of ${value}`)] });
  const aCarousel = (...values: string[]) =>
    project.block(carousel, { quotes: values.map(aQuote) });
  const body = (name: string) =>
    text(
      paragraph(span('Hi '), {
        type: 'inlineBlock',
        item: aQuote(`${name} 1`),
      }),
      { type: 'block', item: aQuote(`${name} 2`) },
      { type: 'block', item: aCarousel(`${name} 3`, `${name} 4`) },
      paragraph(span('Bye')),
    );

  const both = project.addRecord(
    page,
    {
      title: 'Both',
      sections: {
        en: [
          aQuote('en 1'),
          aNote('a note'),
          aCarousel('en 2'),
          aQuote('en 3'),
        ],
        it: [aQuote('it 1')],
      },
      hero: aQuote('hero'),
      aside: aNote('aside'),
      body: { en: body('body en'), it: body('body it') },
    },
    true,
  );
  const draft = project.addRecord(page, {
    title: 'Draft',
    sections: { it: [aCarousel('draft 1')] },
    aside: aQuote('draft aside'),
    body: { it: null },
  });
  const live = project.addRecord(
    article,
    { sections: [aCarousel('article 1', 'article 2')] },
    true,
  );
  return {
    project,
    plugin: { client: project.client(), pluginId: 'plugin' },
    ids: { quote, note, carousel, page, article, both, draft, live },
    aQuote,
  };
}

type Reader = {
  project: FakeProject;
  version: 'current' | 'published';
  /** Read the records that the quotes became, instead of the blocks */
  followLinks: boolean;
  locale: string;
};

const isQuote = (project: FakeProject, itemTypeId: string) =>
  /^quote/.test(project.itemTypes.get(itemTypeId)?.api_key ?? '');

const inLocale = (value: unknown, locale: string) => (value as Json)[locale];

/** The texts that a visitor reads in a value */
function readValue(reader: Reader, value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => readValue(reader, item));
  }
  if (typeof value === 'string') return readText(reader, value);
  if (typeof value !== 'object' || value === null) return [];

  const { attributes, relationships, document, children, item } = value as Json;
  const inner = (value as Json).value;
  if (!attributes) {
    return readValue(reader, [document, children, item, inner]);
  }
  const { id } = (relationships as { item_type: { data: { id: string } } })
    .item_type.data;
  const { text: quote, notes, ...others } = attributes as Json;
  if (!isQuote(reader.project, id)) {
    return readValue(reader, [quote, notes, ...Object.values(others)]);
  }
  return reader.followLinks
    ? []
    : [`quote: ${quote}, notes: ${readValue(reader, notes)}`];
}

/** A text, or the quote behind the ID of a record */
function readText(reader: Reader, value: string): string[] {
  const { project, version, followLinks, locale } = reader;
  const linked = project.records.get(value);
  if (!linked || !isQuote(project, linked.modelId)) return [value];
  if (!followLinks) return [];
  const content = linked[version];
  if (!content) return ['BROKEN LINK'];
  const notes = readValue(reader, inLocale(content.notes, locale));
  return [`quote: ${inLocale(content.text, locale)}, notes: ${notes}`];
}

function readPage(
  project: FakeProject,
  recordId: string,
  version: Reader['version'],
  followLinks: boolean,
): unknown {
  const record = project.records.get(recordId);
  const content = record?.[version];
  if (!content) return null;

  return ['title', 'sections', 'hero', 'aside', 'body'].map((name) =>
    project.locales.map((locale) =>
      project
        .fieldsOf(record.modelId)
        .filter(({ api_key }) => [name, `${name}_links`].includes(api_key))
        .flatMap(({ api_key, localized }) => {
          const value = content[api_key];
          return readValue(
            { project, version, followLinks, locale },
            localized ? inLocale(value, locale) : value,
          );
        })
        .sort(),
    ),
  );
}

function readAll(
  { project, ids }: ReturnType<typeof buildProject>,
  followLinks: boolean,
) {
  return [ids.both, ids.draft, ids.live].flatMap((id) => [
    readPage(project, id, 'current', followLinks),
    readPage(project, id, 'published', followLinks),
  ]);
}

const lostConnection = () => new TypeError('Failed to fetch');

describe('startConversion', () => {
  it('keeps the blocks, and links every one of them to a record', async () => {
    const setup = buildProject();
    const { project, plugin, ids } = setup;
    const before = readAll(setup, false);

    const result = await startConversion(
      plugin,
      ids.quote,
      { replace: false, publish: true },
      noProgress,
    );

    expect(result).toMatchObject({ modelApiKey: 'quotes_conv', skipped: [] });
    expect(readAll(setup, false)).toEqual(before);
    expect(
      [ids.both, ids.draft, ids.live].map((id) =>
        project.status(project.records.get(id) as never),
      ),
    ).toEqual(['published', 'draft', 'published']);
  });

  it('replaces the block without losing a quote, live or draft', async () => {
    const setup = buildProject();
    const { project, plugin, ids } = setup;
    const before = readAll(setup, false);

    const result = await startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: false },
      noProgress,
    );

    expect(result).toMatchObject({ modelApiKey: 'quote', skipped: [] });
    expect(readAll(setup, true)).toEqual(before);
    expect(project.itemTypes.has(ids.quote)).toBe(false);
    expect(project.parameters).toEqual({});
  });

  it('lets a field be empty when only some of its blocks become links', async () => {
    const { project, plugin, ids } = buildProject();
    const fieldOf = (name: string) =>
      project.fieldsOf(ids.page).find(({ api_key }) => api_key === name);
    Object.assign(fieldOf('aside')?.validators ?? {}, { required: {} });
    Object.assign(fieldOf('sections')?.validators ?? {}, {
      size: { min: 1, max: 4 },
    });
    Object.assign(fieldOf('hero')?.validators ?? {}, { required: {} });

    const { warnings } = await startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    );
    expect(fieldOf('aside')?.validators).not.toHaveProperty('required');
    expect(fieldOf('sections')?.validators.size).toEqual({ max: 4 });
    // Every value of this one became a link, so it's still required
    expect(fieldOf('hero')?.validators).toHaveProperty('required');
    expect(warnings).toEqual([
      expect.stringMatching(/: “sections”, “aside”\.$/),
    ]);
  });

  it('deletes nothing when a record has changes that are not published', async () => {
    const { project, plugin, ids, aQuote } = buildProject();
    await plugin.client.items.update(ids.both, { hero: aQuote('new hero') });

    const { issues } = await analyzeBlock(plugin.client, ids.quote, noProgress);
    expect(issues).toMatchObject([{ recordId: ids.both, onlyOnReplace: true }]);

    const conversion = startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    );
    await expect(conversion).rejects.toBeInstanceOf(RecordIssuesError);
    expect(project.writes).not.toContain('fields.destroy');
    expect(project.writes).not.toContain('itemTypes.destroy');
    expect((await loadConversion(plugin))?.stage).toBe('copying');
  });

  it('finds the blocks that only the live version of a record has', async () => {
    const { plugin, ids } = buildProject();
    await plugin.client.items.update(ids.both, {
      hero: null,
      sections: { en: [], it: [] },
      body: { en: null, it: null },
    });
    const { issues, hiddenBlocksCount } = await analyzeBlock(
      plugin.client,
      ids.quote,
      noProgress,
    );
    expect(issues).toMatchObject([{ recordId: ids.both, onlyOnReplace: true }]);
    expect(hiddenBlocksCount).toBe(0);
  });

  it('skips a record with validation errors when it keeps the block', async () => {
    const { project, plugin, ids } = buildProject();
    (project.records.get(ids.draft) as { valid: boolean }).valid = false;

    const result = await startConversion(
      plugin,
      ids.quote,
      { replace: false, publish: false },
      noProgress,
    );
    expect(result.skipped).toMatchObject([{ recordId: ids.draft }]);
  });

  it('starts again from the latest version when someone saves a record', async () => {
    const setup = buildProject();
    const { project, plugin, ids, aQuote } = setup;
    let saves = 0;
    project.beforeWrite = (name, [id]) => {
      if (name !== 'items.update' || id !== ids.live || saves > 0) return;
      saves += 1;
      const record = project.records.get(ids.live) as never as {
        current: { sections: Array<{ attributes: { quotes: unknown[] } }> };
        version: number;
      };
      record.current.sections[0].attributes.quotes.push(aQuote('just added'));
      record.version += 1;
    };

    await startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    );
    expect(saves).toBe(1);
    expect(
      JSON.stringify(readPage(project, ids.live, 'published', true)),
    ).toContain('just added');
  });

  it("doesn't publish what an editor saves while it runs", async () => {
    const { project, plugin, ids } = buildProject();
    let saved = false;
    project.beforeWrite = (name) => {
      // The records were scanned already, and none was changed yet
      if (saved || name !== 'items.create') return;
      saved = true;
      const record = project.records.get(ids.both) as never as {
        current: Json;
        version: number;
      };
      record.current = { ...record.current, title: 'Not ready yet' };
      record.version += 1;
    };

    const conversion = startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    );
    await expect(conversion).rejects.toMatchObject({
      issues: [{ recordId: ids.both, reason: 'Has unpublished changes' }],
    });
    const { current, published } = project.records.get(ids.both) as never as {
      current: Json;
      published: Json;
    };
    expect(current.title).toBe('Not ready yet');
    expect(published.title).toBe('Both');
    expect(project.writes).not.toContain('fields.destroy');
  });

  it('copies again a block that changed after it was copied', async () => {
    const { project, plugin, ids } = buildProject();
    let edited = false;
    project.afterWrite = (name) => {
      // The article is the last record: the hero was copied long before
      if (edited || name !== 'items.publish') return;
      const { hero } = project.records.get(ids.both)?.current as {
        hero: { attributes: { text: string } };
      };
      hero.attributes.text = 'edited hero';
      edited = true;
    };

    await startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    );
    expect(
      JSON.stringify(readPage(project, ids.both, 'published', true)),
    ).toContain('edited hero');
  });

  it('deletes nothing while the records keep changing', async () => {
    const { project, plugin, ids } = buildProject();
    let edits = 0;
    project.afterWrite = (name) => {
      if (name !== 'items.publish') return;
      const { hero } = project.records.get(ids.both)?.current as {
        hero: { attributes: { text: string } };
      };
      edits += 1;
      hero.attributes.text = `edit ${edits}`;
    };

    await expect(
      startConversion(
        plugin,
        ids.quote,
        { replace: true, publish: true },
        noProgress,
      ),
    ).rejects.toThrow('keep changing');
    expect(project.writes).not.toContain('fields.destroy');
  });

  it("doesn't make a second record when the answer of the API got lost", async () => {
    const setup = buildProject();
    const { project, plugin, ids } = setup;
    const before = readAll(setup, false);
    const lost = new Set<unknown>();
    // The client sends the request again by itself, and the record is there
    const { create } = plugin.client.items;
    plugin.client.items.create = (async (body: { id: string }) => {
      if (!lost.has(body.id)) {
        lost.add(body.id);
        await create.call(plugin.client.items, body as never);
      }
      return create.call(plugin.client.items, body as never);
    }) as typeof create;

    const { recordsCount } = await startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    );
    expect(readAll(setup, true)).toEqual(before);
    const modelIds = [...project.records.values()].map((r) => r.modelId);
    const modelId = [...project.itemTypes.values()].find(
      ({ api_key }) => api_key === 'quote',
    )?.id;
    expect(modelIds.filter((id) => id === modelId)).toHaveLength(recordsCount);
  });

  it('finds every record of a big project, and tells how far it is', async () => {
    const project = new FakeProject();
    const quote = project.addBlock('quote');
    const models = ['page', 'article', 'empty'].map((name) =>
      project.addItemType(name),
    );
    for (const model of models) {
      project.addField(model, 'quote', 'single_block', {
        validators: { single_block_blocks: { item_types: [quote] } },
      });
    }
    // Several pages of 200 records, and two of every three have the block
    for (let i = 0; i < 1300; i++) {
      const value = i % 3 === 0 ? null : project.block(quote, {});
      project.addRecord(models[i % 2], { quote: value }, i % 5 === 0);
    }

    const steps: ConversionProgress[] = [];
    const analysis = await analyzeBlock(project.client(), quote, (progress) =>
      steps.push(progress),
    );
    expect(analysis.recordsCount).toBe(866);
    expect(analysis.hiddenBlocksCount).toBe(0);

    const percentages = steps.map(({ percentage }) => percentage);
    expect(percentages).toEqual([...percentages].sort((a, b) => a - b));
    expect(Math.max(...percentages)).toBeLessThanOrEqual(100);
    expect(new Set(percentages).size).toBeGreaterThan(10);
    expect(new Set(steps.map(({ details }) => details))).toEqual(
      new Set(['In “quote”', 'In “page”', 'In “article”', 'In “empty”']),
    );
  });

  it('never moves the progress back, and shows every step', async () => {
    const { plugin, ids } = buildProject();
    const steps: ConversionProgress[] = [];
    const onProgress = (progress: ConversionProgress) => steps.push(progress);
    const readSteps = () => {
      const percentages = steps.map(({ percentage }) => percentage);
      expect(percentages).toEqual([...percentages].sort((a, b) => a - b));
      expect(Math.max(...percentages)).toBeLessThanOrEqual(100);
      return [...new Set(steps.splice(0).map(({ step }) => step))];
    };

    const keep = { replace: false, publish: true };
    await startConversion(plugin, ids.quote, keep, onProgress);
    expect(readSteps()).toEqual(['Creating the model', 'Copying the blocks']);

    const replace = { replace: true, publish: true };
    await startConversion(plugin, ids.quote, replace, onProgress);
    expect(readSteps()).toEqual([
      'Creating the model',
      'Copying the blocks',
      'Checking the copies',
      'Deleting the original block',
    ]);
  });

  it('refuses a block that can contain itself', async () => {
    const project = new FakeProject();
    const section = project.addBlock('section');
    project.addField(section, 'items', 'rich_text', {
      validators: { rich_text_blocks: { item_types: [section] } },
    });
    await expect(
      analyzeBlock(project.client(), section, noProgress),
    ).rejects.toThrow('can contain itself');
  });

  it("doesn't start while another conversion isn't finished", async () => {
    const { project, plugin, ids } = buildProject();
    project.parameters = { conversion: { stage: 'copying' } };
    await expect(
      startConversion(
        plugin,
        ids.quote,
        { replace: true, publish: true },
        noProgress,
      ),
    ).rejects.toThrow("Another conversion isn't finished");
    expect(project.writes).toEqual([]);
  });

  it("doesn't delete anything when the conversion was undone elsewhere", async () => {
    const { project, plugin, ids } = buildProject();
    project.afterWrite = (name) => {
      const conversion = project.parameters.conversion as Conversion;
      if (name === 'items.publish') conversion.stage = 'undoing';
    };
    await expect(
      startConversion(
        plugin,
        ids.quote,
        { replace: true, publish: true },
        noProgress,
      ),
    ).rejects.toThrow('changed in another tab');
    expect(project.writes).not.toContain('fields.destroy');
  });
});

describe('an undo that stops at any change', () => {
  /** A conversion that added everything, and stopped before its last change */
  async function copied() {
    const setup = buildProject();
    const before = setup.project.snapshot();
    const { project, plugin, ids } = setup;
    project.beforeWrite = (name) => {
      if (name === 'plugins.update' && project.parameters.conversion) {
        throw lostConnection();
      }
    };
    await startConversion(
      plugin,
      ids.quote,
      { replace: true, publish: true },
      noProgress,
    ).catch(() => {});
    project.beforeWrite = () => {};
    project.writes = [];
    const conversion = (await loadConversion(plugin)) as Conversion;
    return { project, plugin, before, conversion };
  }

  it('can be finished', async () => {
    const whole = await copied();
    await undoConversion(whole.plugin, whole.conversion, noProgress);
    expect(whole.project.snapshot()).toEqual(whole.before);

    for (let write = 1; write < whole.project.writes.length; write++) {
      const { project, plugin, before, conversion } = await copied();
      const disconnect = () => {
        if (project.writes.length >= write) throw lostConnection();
      };
      project.beforeWrite = disconnect;
      project.afterWrite = disconnect;
      await expect(
        undoConversion(plugin, conversion, noProgress),
      ).rejects.toThrow('Failed to fetch');
      project.beforeWrite = () => {};
      project.afterWrite = () => {};

      const stopped = (await loadConversion(plugin)) as Conversion;
      expect(stopped.stage, `write ${write}`).toBe('undoing');
      await undoConversion(plugin, stopped, noProgress);
      expect(project.snapshot(), `write ${write}`).toEqual(before);
    }
  });
});

describe('a conversion that stops at any change', () => {
  /** Runs a conversion that loses its connection at the given change */
  async function interrupt(
    setup: ReturnType<typeof buildProject>,
    replace: boolean,
    writeNumber: number,
  ): Promise<Conversion | null> {
    const { project, plugin, ids } = setup;
    const disconnect = () => {
      if (project.writes.length >= writeNumber) throw lostConnection();
    };
    project.beforeWrite = disconnect;
    project.afterWrite = disconnect;
    await startConversion(
      plugin,
      ids.quote,
      { replace, publish: true },
      noProgress,
    ).catch(() => {});
    project.beforeWrite = () => {};
    project.afterWrite = () => {};
    return loadConversion(plugin);
  }

  async function countWrites(replace: boolean): Promise<number> {
    const { project, plugin, ids } = buildProject();
    await startConversion(
      plugin,
      ids.quote,
      { replace, publish: true },
      noProgress,
    );
    return project.writes.length;
  }

  for (const replace of [false, true]) {
    const mode = replace ? 'replacing' : 'keeping';

    it(`can continue without losing content, ${mode} the block`, async () => {
      const total = await countWrites(replace);
      for (let write = 1; write < total; write++) {
        const setup = buildProject();
        const before = readAll(setup, false);
        const conversion = await interrupt(setup, replace, write);
        expect(conversion, `write ${write}`).not.toBeNull();
        await runConversion(setup.plugin, conversion as Conversion, noProgress);
        expect(readAll(setup, replace), `write ${write}`).toEqual(before);
        expect(setup.project.parameters, `write ${write}`).toEqual({});
      }
    });

    it(`can be undone completely, ${mode} the block`, async () => {
      const total = await countWrites(replace);
      for (let write = 1; write < total; write++) {
        const setup = buildProject();
        const before = setup.project.snapshot();
        const content = readAll(setup, false);
        const conversion = await interrupt(setup, replace, write);
        if (conversion?.stage === 'replacing') {
          await expect(
            undoConversion(setup.plugin, conversion, noProgress),
          ).rejects.toThrow('already being deleted');
          continue;
        }
        // Until then, nothing of the original content moved
        expect(readAll(setup, false), `write ${write}`).toEqual(content);
        await undoConversion(
          setup.plugin,
          conversion as Conversion,
          noProgress,
        );
        expect(setup.project.snapshot(), `write ${write}`).toEqual(before);
      }
    });
  }
});
