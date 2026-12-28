import { ApiError, type Client } from '@datocms/cma-client-browser';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import type { JsonObject } from './dump/format';
import { line, rawSchema, resource } from './test/fixtures';
import { prepare } from './prepare';
import { runImport } from './run';

const schema = rawSchema(
  [
    {
      id: 'article',
      workflow: 'wf',
      fields: [
        { apiKey: 'title', type: 'string' },
        { apiKey: 'rank', type: 'integer', defaultValue: 1 },
        { apiKey: 'related', type: 'links' },
        { apiKey: 'cover', type: 'file' },
        { apiKey: 'sections', type: 'rich_text' },
      ],
    },
    { id: 'author', draftMode: false, fields: [{ apiKey: 'name', type: 'string' }] },
    {
      id: 'card',
      block: true,
      fields: [
        { apiKey: 'by', type: 'link' },
        { apiKey: 'stars', type: 'integer', defaultValue: 5 },
      ],
    },
  ],
  ['en'],
  [{ id: 'wf', stages: [{ id: 'new', initial: true }, { id: 'approved' }] }],
);

const records = [
  line(
    'a1',
    'article',
    {
      title: 'One',
      related: ['a2'],
      cover: { upload_id: '55' },
      sections: [resource('900', 'card', { by: '7' })],
    },
    { meta: { created_at: '2024-01-01T00:00:00Z', stage: 'approved' } },
  ),
  line(
    'a2',
    'article',
    {
      title: 'Two, edited',
      related: ['a1'],
      sections: [resource('b9', 'card', { by: '7', stars: null })],
    },
    {
      status: 'updated',
      published: { title: 'Two', related: ['a1'] },
      meta: { created_at: '2024-01-02T00:00:00Z', stage: 'new' },
    },
  ),
  line('a3', 'article', { title: 'Draft', rank: null }, { status: 'draft' }),
  line('7', 'author', { name: 'Ada' }),
];

const uploads = [
  { id: 'u1', filename: 'a.png', url: 'https://assets.test/a.png', md5: '1'.repeat(32), size: 3, tags: ['x'], upload_collection: { id: 'f2' } },
  { id: '55', filename: 'b.png', url: 'https://assets.test/b.png', md5: '2'.repeat(32), size: 3, tags: [], upload_collection: null },
];
const folders = [
  { id: 'f2', label: 'Child', position: 1, parent: { id: 'f1' } },
  { id: 'f1', label: 'Root', position: 1, parent: null },
];

async function dumpFile(
  moreUploads: unknown[] = [],
  moreFolders: unknown[] = [],
): Promise<Blob> {
  const zip = new ZipWriter(new BlobWriter());
  const lines = (rows: unknown[]) =>
    new TextReader(rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  await zip.add(
    'manifest.json',
    new TextReader(
      JSON.stringify({
        format: 'datocms-project-dump',
        version: 1,
        includesAssets: false,
        counts: {
          records: 4,
          uploads: 2 + moreUploads.length,
          uploadCollections: 2 + moreFolders.length,
        },
      }),
    ),
  );
  await zip.add('schema.json', new TextReader(JSON.stringify(schema)));
  await zip.add('records/000001.jsonl', lines(records));
  await zip.add(
    'uploads/000001.jsonl',
    lines([...uploads, ...moreUploads]),
  );
  await zip.add(
    'upload-collections/000001.jsonl',
    lines([...folders, ...moreFolders]),
  );
  await zip.add('assets/u1/a.png', new TextReader('png'));
  return zip.close();
}

/**
 * A client that records every write, in order. `foldersHere` are the asset
 * folders the project starts with; `byLocale` makes it a project that hands
 * out asset metadata by locale.
 */
function fakeClient(
  options: { foldersHere?: JsonObject[]; byLocale?: boolean } = {},
) {
  const calls: [string, ...unknown[]][] = [];
  const md5: Record<string, string> = {
    'a.png': '1'.repeat(32),
    'b.png': '2'.repeat(32),
  };
  const count = (name: string) => calls.filter(([call]) => call === name).length;
  const foldersHere = options.foldersHere ?? [];
  const client = {
    site: {
      find: async () => ({
        meta: { non_localized_focal_points: !options.byLocale },
      }),
    },
    uploadCollections: {
      create: async (body: JsonObject) => void calls.push(['folder', body]),
      find: async (id: string) => foldersHere.find((folder) => folder.id === id),
      update: async (id: string, body: JsonObject) =>
        void calls.push(['folder-update', id, body]),
      list: async () => [
        ...foldersHere,
        ...calls
          .filter(([call]) => call === 'folder')
          .map(([, body]) => ({ id: (body as JsonObject).id })),
      ],
    },
    uploads: {
      createFromFileOrBlob: async ({ fileOrBlob, ...body }: JsonObject) => {
        calls.push(['asset', body, await (fileOrBlob as Blob).text()]);
        return { md5: md5[String(body.filename)] };
      },
      rawList: async () => ({ meta: { total_count: count('asset') } }),
    },
    items: {
      rawCreate: async ({ data }: { data: JsonObject }) =>
        void calls.push(['create', data.id, data]),
      rawUpdate: async (id: string, { data }: { data: JsonObject }) =>
        void calls.push(['update', id, data.attributes ?? data.meta]),
      publish: async (id: string) => void calls.push(['publish', id]),
      rawList: async (query: JsonObject) => {
        calls.push(['count', query.filter]);
        return { meta: { total_count: count('create') } };
      },
    },
  };
  return { calls, client: client as unknown as Client };
}

describe('runImport', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('recreates folders, assets and records with their IDs and states', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('downloaded')),
    );
    const prepared = await prepare(await dumpFile());
    expect(prepared.problems).toEqual([]);
    expect(prepared.legacyIds).toBe(3);
    const { calls, client } = fakeClient();
    const steps = new Set<string>();
    const result = await runImport(prepared, client, {
      onProgress: ({ step }) => steps.add(step),
    });

    const newId = (kind: string, oldId: string) => {
      const entry = result.replacedIds.find(
        (replaced) => replaced.kind === kind && replaced.oldId === oldId,
      );
      if (!entry) throw new Error(`${kind} ${oldId} was not replaced`);
      return entry.newId;
    };
    expect(result).toMatchObject({ records: 4, uploads: 2, folders: 2 });
    expect(result.replacedIds).toHaveLength(3);
    expect([...steps]).toEqual(['folders', 'assets', 'records', 'finishing']);

    const of = (name: string) => calls.filter(([call]) => call === name);
    expect(of('folder').map(([, body]) => body)).toEqual([
      { id: 'f1', label: 'Root', position: 1, parent: null },
      { id: 'f2', label: 'Child', position: 1, parent: { type: 'upload_collection', id: 'f1' } },
    ]);
    // The first asset's file comes from the dump, the second from its URL.
    expect(of('asset').map(([, body, file]) => [(body as JsonObject).id, file])).toEqual(
      expect.arrayContaining([
        ['u1', 'png'],
        [newId('upload', '55'), 'downloaded'],
      ]),
    );
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toBe(
      'https://assets.test/b.png?skip-default-optimizations=true&svg-sanitize=false',
    );

    const created = Object.fromEntries(
      of('create').map(([, id, data]) => [id, data as JsonObject]),
    );
    const author = newId('record', '7');
    // The older article of the loop starts without its link to the newer one.
    expect(created.a1).toEqual({
      type: 'item',
      id: 'a1',
      attributes: {
        title: 'One',
        related: [],
        cover: { upload_id: newId('upload', '55') },
        sections: [
          {
            type: 'item',
            id: newId('record', '900'),
            attributes: { by: author },
            relationships: { item_type: { data: { type: 'item_type', id: 'card' } } },
          },
        ],
      },
      relationships: { item_type: { data: { type: 'item_type', id: 'article' } } },
      meta: {
        created_at: '2024-01-01T00:00:00Z',
        first_published_at: '2024-01-02T00:00:00.000+00:00',
      },
    });
    // A record with unpublished changes is created from what was published.
    expect((created.a2.attributes as JsonObject).title).toBe('Two');
    expect((created.a3.meta as JsonObject).first_published_at).toBeUndefined();

    // Blocks are records to the API, so only the models with records count.
    expect(of('count')).toEqual([['count', { type: 'article,author' }]]);

    const order = calls
      .filter(([call]) => !['folder', 'asset', 'count'].includes(call))
      .map(([call, id]) => `${call} ${id}`);
    const before = (first: string, second: string) =>
      expect(order.indexOf(first)).toBeLessThan(order.indexOf(second));
    before(`create ${author}`, 'create a1');
    before('publish a1', 'create a2');
    before('publish a2', 'update a1');
    // The author's model has no draft mode, and the draft stays a draft.
    expect(order).not.toContain(`publish ${author}`);
    expect(order).not.toContain('publish a3');
    expect(of('publish').filter(([, id]) => id === 'a1')).toHaveLength(2);
    expect(of('update')).toEqual(
      expect.arrayContaining([
        ['update', 'a1', { related: ['a2'] }],
        ['update', 'a1', { stage: 'approved' }],
      ]),
    );
    // The API fills an empty field that has a default value when it creates
    // a record or a block: the empty value is written once more afterwards.
    expect(of('update').filter(([, id]) => id === 'a3')).toEqual([
      ['update', 'a3', { title: 'Draft', rank: null }],
    ]);
    before('create a3', 'update a3');
    const edited = {
      title: 'Two, edited',
      related: ['a1'],
      sections: [
        {
          type: 'item',
          id: 'b9',
          attributes: { by: author, stars: null },
          relationships: { item_type: { data: { type: 'item_type', id: 'card' } } },
        },
      ],
    };
    expect(of('update').filter(([, id]) => id === 'a2')).toEqual([
      ['update', 'a2', edited],
      ['update', 'a2', edited],
    ]);
    expect(of('update')).toHaveLength(5);
  });

  it('uses the asset folders a duplicated project comes with', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('downloaded')),
    );
    const prepared = await prepare(
      await dumpFile([], [{ id: '77', label: 'Renamed', position: 2, parent: null }]),
    );
    const { calls, client } = fakeClient({
      foldersHere: [
        { id: 'f1', label: 'Root', position: 1, parent: null },
        { id: '77', label: 'Old name', position: 2, parent: null },
      ],
    });
    const result = await runImport(prepared, client);

    const of = (name: string) => calls.filter(([call]) => call === name);
    // Only the folder that is missing is created; one that differs is updated.
    expect(of('folder').map(([, body]) => (body as JsonObject).id)).toEqual(['f2']);
    expect(of('folder-update')).toEqual([
      ['folder-update', '77', { label: 'Renamed', position: 2, parent: null }],
    ]);
    // A folder that is already there keeps its ID, a numeric one too.
    expect(result.folders).toBe(3);
    expect(result.replacedIds.filter(({ kind }) => kind === 'folder')).toEqual([]);
  });

  it.each([
    ['by field', false],
    ['by locale', true],
  ])('imports a video from its streaming copy and sets its poster frame once it is processed (metadata %s)', async (_shape, byLocale) => {
    const metadata = { alt: {}, title: {}, custom_data: {}, focal_point: null };
    const sent = (posterTime: number | null) =>
      byLocale
        ? {
            en: {
              alt: null,
              title: null,
              custom_data: {},
              focal_point: null,
              poster_time: posterTime,
            },
          }
        : { ...metadata, poster_time: posterTime };
    const video = {
      id: 'v1',
      filename: 'clip.mp4',
      url: 'https://assets.test/clip.mp4',
      md5: 'original',
      size: 9,
      tags: [],
      upload_collection: null,
      default_field_metadata: { ...metadata, poster_time: 2 },
      mux_playback_id: 'play',
      mux_mp4_highest_res: 'medium',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL | string) =>
        String(url).startsWith('https://assets.test/clip.mp4')
          ? new Response('Serving raw videos is disabled', { status: 422 })
          : new Response(String(url)),
      ),
    );
    const prepared = await prepare(await dumpFile([video]));
    const { calls, client } = fakeClient({ byLocale });
    let refusals = 2;
    client.uploads.update = (async (id: string, body: JsonObject) => {
      if (refusals-- > 0)
        throw new ApiError({
          request: { url: '', method: 'PUT', headers: {} },
          response: {
            status: 422,
            statusText: '',
            headers: {},
            body: {
              data: [
                {
                  id: 'e',
                  type: 'api_error',
                  attributes: {
                    code: 'INVALID_FIELD',
                    details: {
                      field: byLocale
                        ? 'default_field_metadata.en.poster_time'
                        : 'default_field_metadata.poster_time',
                    },
                  },
                },
              ],
            },
          },
        });
      calls.push(['poster', id, body]);
    }) as never;
    vi.stubGlobal('setTimeout', (work: () => void) => {
      work();
      return 0;
    });
    const result = await runImport(prepared, client);

    const created = calls.find(
      ([call, body]) => call === 'asset' && (body as JsonObject).id === 'v1',
    );
    // Another encoding of the video: its checksum cannot match the original's.
    expect(created?.[2]).toBe('https://stream.mux.com/play/medium.mp4');
    expect((created?.[1] as JsonObject).default_field_metadata).toEqual(
      sent(null),
    );
    expect(calls.filter(([call]) => call === 'poster')).toEqual([
      ['poster', 'v1', { default_field_metadata: sent(2) }],
    ]);
    expect(result.streamedVideos).toEqual(['clip.mp4']);
    expect(result.withoutPoster).toEqual([]);
  });

  it.each([
    ['the source', `${'1'.repeat(32)}-1`, '3'.repeat(32)],
    ['the destination', '1'.repeat(32), `${'3'.repeat(32)}-2`],
  ])('compares sizes when the checksum of %s is not an MD5', async (_, md5, createdMd5) => {
    const asset = {
      id: 'u2',
      filename: 'c.bin',
      url: 'https://assets.test/c.bin',
      md5,
      size: 3,
      tags: [],
      upload_collection: null,
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('abc')));
    const importWith = async (size: number) => {
      const { client } = fakeClient();
      const create = client.uploads.createFromFileOrBlob;
      client.uploads.createFromFileOrBlob = (async (
        body: Parameters<typeof create>[0],
      ) => {
        const created = await create(body);
        return body.filename === asset.filename
          ? { md5: createdMd5, size }
          : created;
      }) as never;
      return runImport(await prepare(await dumpFile([asset])), client);
    };

    expect((await importWith(3)).uploads).toBe(3);
    await expect(importWith(4)).rejects.toThrow(
      'The asset c.bin (u2) could not be imported: the uploaded file differs',
    );
  });

  it('stops at the first failure and says which record failed', async () => {
    const prepared = await prepare(await dumpFile());
    const { client } = fakeClient();
    client.uploads.createFromFileOrBlob = (async () => ({ md5: 'f'.repeat(32) })) as never;
    await expect(runImport(prepared, client)).rejects.toThrow(
      /^The asset [ab]\.png \((u1|55)\) could not be imported: the uploaded file differs/,
    );
  });
});
