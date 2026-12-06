import type { Client } from '@datocms/cma-client-browser';
import type { JsonObject } from './dump/format';
import { parseSchema } from './schema/schema';
import { rawSchema } from './test/fixtures';
import { preflight } from './preflight';
import type { Prepared } from './prepare';

const raw = rawSchema([
  { id: 'article', fields: [{ apiKey: 'title', type: 'string' }] },
]);

const siteOf = (settings: { timezone?: string; meta?: JsonObject } = {}) => ({
  data: {
    ...raw.site.data,
    attributes: {
      ...raw.site.data.attributes,
      timezone: settings.timezone ?? 'Europe/Rome',
    },
    meta: {
      improved_timezone_management: true,
      milliseconds_in_datetime: false,
      ...settings.meta,
    },
  },
  included: raw.site.included,
});

/** A dump of two records, one 400-byte asset and two asset folders. */
function prepared(
  over: Partial<Prepared> = {},
  site: Parameters<typeof siteOf>[0] = {},
): Prepared {
  return {
    dump: {
      manifest: { includesAssets: true },
      schema: { ...raw, site: siteOf(site) },
    },
    schema: parseSchema(raw),
    fingerprint: 'abcd',
    folders: [
      { id: 'f1', label: 'Root', position: 1, parent: null },
      { id: '77', label: 'Old', position: 2, parent: null },
    ],
    uploads: [{ id: 'u1', filename: 'a.png', size: 400 }],
    recordParts: [],
    plan: {
      records: [{ id: 'a1' }, { id: 'a2' }],
      problems: [],
      counts: { draft: 0, updated: 0, published: 2, legacyIds: 0, schedules: 0 },
      largest: { blocks: 12, blocksIn: 'a1', depth: 2, depthIn: 'a2' },
    },
    problems: [],
    legacyIds: 1,
    ...over,
  } as unknown as Prepared;
}

/** A project with the dump's schema, no content and room for the dump. */
function project(
  over: {
    site?: Parameters<typeof siteOf>[0];
    folders?: string[];
    records?: number;
    extras?: JsonObject | null;
    limits?: JsonObject[];
  } = {},
): Client {
  const total = (count: number) => ({ meta: { total_count: count } });
  return {
    site: { rawFind: async () => siteOf(over.site) },
    workflows: { list: async () => [] },
    users: { findMe: async () => ({ type: 'account' }) },
    webhooks: { list: async () => [] },
    publicInfo: {
      find: async () => ({
        extras:
          over.extras === undefined
            ? {
                blocks_depth: 3,
                blocks_per_item: 600,
                maximum_single_upload_bytes: 1000,
              }
            : over.extras,
      }),
    },
    subscriptionLimits: {
      list: async () => {
        if (!over.limits) throw new Error('NOT_ON_PER_SITE_PRICING');
        return over.limits;
      },
    },
    items: { rawList: async () => total(over.records ?? 0) },
    uploads: { rawList: async () => total(0) },
    uploadCollections: {
      list: async () => (over.folders ?? []).map((id) => ({ id })),
    },
  } as unknown as Client;
}

const target = { environment: 'main', primary: false };
const check = async (dump: Prepared, client: Client) => {
  const findings = await preflight(dump, client, target);
  const titles = (level: string) =>
    findings.filter((f) => f.level === level).map((f) => f.title);
  return { errors: titles('error'), warnings: titles('warning'), ok: titles('ok') };
};

describe('preflight', () => {
  it('accepts an empty project with the same schema and settings', async () => {
    const { errors, warnings, ok } = await check(prepared(), project());
    expect(errors).toEqual([]);
    expect(ok).toContain('This environment has no content.');
    expect(warnings).toEqual([expect.stringMatching(/^1 numeric ID will change/)]);
  });

  it('accepts the asset folders a duplicated project comes with', async () => {
    const { errors, warnings, ok } = await check(
      prepared(),
      project({ folders: ['f1', '77'] }),
    );
    expect(errors).toEqual([]);
    expect(ok).toContain(
      'This environment has no content, only 2 asset folders of the dump.',
    );
    // The numeric folder is already there, so its ID stays.
    expect(warnings).toEqual([]);
  });

  it('refuses records, and asset folders the dump does not have', async () => {
    const { errors } = await check(
      prepared(),
      project({ folders: ['f1', 'other'], records: 3 }),
    );
    expect(errors).toEqual([
      'This environment is not empty: it has 3 records and 1 asset folder the dump does not have.',
    ]);
  });

  it('refuses a project that reads dates another way', async () => {
    const legacy = { meta: { improved_timezone_management: false } };
    expect((await check(prepared({}, legacy), project())).errors).toEqual([
      expect.stringMatching(/active in this project and was not in the source/),
    ]);
    expect(
      (
        await check(
          prepared({}, legacy),
          project({ site: { ...legacy, timezone: 'Europe/London' } }),
        )
      ).errors,
    ).toEqual([
      expect.stringMatching(/Set this project’s time zone to Europe\/Rome/),
    ]);
    // With the update active on both sides a date keeps its instant.
    expect(
      (await check(prepared(), project({ site: { timezone: 'Europe/London' } })))
        .errors,
    ).toEqual([]);
  });

  it('warns when milliseconds would be lost', async () => {
    const { errors, warnings } = await check(
      prepared({ legacyIds: 0 }, { meta: { milliseconds_in_datetime: true } }),
      project(),
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([expect.stringMatching(/lose their milliseconds/)]);
  });

  it('refuses what goes over the plan of the project', async () => {
    const { errors } = await check(
      prepared(),
      project({
        extras: {
          blocks_depth: 1,
          blocks_per_item: 10,
          maximum_single_upload_bytes: 300,
        },
        limits: [
          { code: 'items', usage: 0, limit: 1 },
          { code: 'uploadable_bytes', usage: 0, limit: 399 },
        ],
      }),
    );
    expect(errors).toEqual([
      expect.stringMatching(/^1 asset is larger than the 0 MB/),
      'The record a1 has 12 blocks, and this project’s plan allows 10 in one record.',
      'The record a2 nests blocks 2 levels deep, and this project’s plan allows 1.',
      'The dump has 2 records, and this project’s plan allows 1.',
      expect.stringMatching(/^The dump’s assets take 0 MB/),
    ]);
  });

  it('skips the limits a project does not tell', async () => {
    const { errors } = await check(
      prepared(),
      project({ extras: null, limits: [{ code: 'items', usage: 0, limit: null }] }),
    );
    expect(errors).toEqual([]);
  });
});
