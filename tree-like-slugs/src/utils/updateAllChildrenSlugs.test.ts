import type { Client } from '@datocms/cma-client-browser';
import { describe, expect, it, vi } from 'vitest';
import updateAllChildrenSlugs from './updateAllChildrenSlugs';

type FakeRecord = {
  id: string;
  parent_id: string | null;
  slug: unknown;
  meta: { current_version: string };
};

function fakeClient(records: FakeRecord[]) {
  const update = vi.fn(async (id: string, body: Record<string, unknown>) => {
    const record = records.find((candidate) => candidate.id === id);
    if (record) record.slug = body.slug;
  });
  const listPagedIterator = vi.fn(async function* (query: {
    filter: { fields: { parent: { eq: string } } };
  }) {
    const parentId = query.filter.fields.parent.eq;
    yield* records.filter((record) => record.parent_id === parentId);
  });
  const client = { items: { listPagedIterator, update } };
  return { client: client as unknown as Client, update };
}

function record(id: string, parentId: string | null, slug: unknown) {
  return {
    id,
    parent_id: parentId,
    slug,
    meta: { current_version: `v-${id}` },
  };
}

describe('updateAllChildrenSlugs', () => {
  it('prefixes every descendant with its parent slug', async () => {
    const records = [
      record('child', 'root', 'old/child'),
      record('grandchild', 'child', 'old/child/grandchild'),
      record('sibling', 'root', 'old/sibling'),
    ];
    const { client, update } = fakeClient(records);

    await updateAllChildrenSlugs(client, 'model', 'root', 'slug', 'new');

    expect(records.map((item) => item.slug)).toEqual([
      'new/child',
      'new/child/grandchild',
      'new/sibling',
    ]);
    expect(update).toHaveBeenCalledWith('child', {
      slug: 'new/child',
      meta: { current_version: 'v-child' },
    });
  });

  it('updates localized slugs and stops a branch where a locale is missing', async () => {
    const records = [
      record('child', 'root', { en: 'old/child', it: null }),
      record('grandchild', 'child', { en: 'old/child/leaf', it: 'foglia' }),
    ];
    const { client } = fakeClient(records);

    await updateAllChildrenSlugs(client, 'model', 'root', 'slug', {
      en: 'new',
      it: 'nuovo',
    });

    expect(records[0].slug).toEqual({ en: 'new/child', it: null });
    expect(records[1].slug).toEqual({ en: 'new/child/leaf', it: 'foglia' });
  });

  it('skips writes for children that already have the right slug', async () => {
    const { client, update } = fakeClient([
      record('child', 'root', 'new/child'),
    ]);

    await updateAllChildrenSlugs(client, 'model', 'root', 'slug', 'new');

    expect(update).not.toHaveBeenCalled();
  });

  it('rejects a cycle instead of looping forever', async () => {
    const { client } = fakeClient([
      record('a', 'root', 'old/a'),
      record('root', 'a', 'old'),
    ]);

    await expect(
      updateAllChildrenSlugs(client, 'model', 'root', 'slug', 'new'),
    ).rejects.toThrow('cycle');
  });

  it('never runs more than four requests at the same time', async () => {
    const records: FakeRecord[] = [];
    for (let branch = 0; branch < 12; branch += 1) {
      records.push(record(`b${branch}`, 'root', `old/b${branch}`));
      for (let leaf = 0; leaf < 3; leaf += 1) {
        records.push(
          record(`b${branch}-${leaf}`, `b${branch}`, `old/b${branch}/l${leaf}`),
        );
      }
    }

    let running = 0;
    let peak = 0;
    async function tracked<T>(work: () => T): Promise<T> {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 1));
      running -= 1;
      return work();
    }

    const client = {
      items: {
        listPagedIterator: async function* (query: {
          filter: { fields: { parent: { eq: string } } };
        }) {
          yield* await tracked(() =>
            records.filter(
              (item) => item.parent_id === query.filter.fields.parent.eq,
            ),
          );
        },
        update: (id: string, body: Record<string, unknown>) =>
          tracked(() => {
            const item = records.find((candidate) => candidate.id === id);
            if (item) item.slug = body.slug;
          }),
      },
    } as unknown as Client;

    await updateAllChildrenSlugs(client, 'model', 'root', 'slug', 'new');

    expect(peak).toBe(4);
    expect(records.every((item) => String(item.slug).startsWith('new/'))).toBe(
      true,
    );
    expect(records.find((item) => item.id === 'b7-2')?.slug).toBe('new/b7/l2');
  });

  it("saves a record before it lists that record's children", async () => {
    const calls: string[] = [];
    const records = [
      record('child', 'root', 'old/child'),
      record('grandchild', 'child', 'old/child/grandchild'),
    ];
    const client = {
      items: {
        listPagedIterator: async function* (query: {
          filter: { fields: { parent: { eq: string } } };
        }) {
          calls.push(`list ${query.filter.fields.parent.eq}`);
          yield* records.filter(
            (item) => item.parent_id === query.filter.fields.parent.eq,
          );
        },
        update: async (id: string) => {
          calls.push(`update ${id}`);
        },
      },
    } as unknown as Client;

    await updateAllChildrenSlugs(client, 'model', 'root', 'slug', 'new');

    expect(calls).toEqual([
      'list root',
      'update child',
      'list child',
      'update grandchild',
      'list grandchild',
    ]);
  });

  it('stops sending requests after one of them fails', async () => {
    const records: FakeRecord[] = [];
    for (let index = 0; index < 20; index += 1) {
      records.push(record(`c${index}`, 'root', `old/c${index}`));
    }
    const { client, update } = fakeClient(records);
    update.mockImplementation(async (id: string) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (id === 'c1') throw new Error('stale version');
    });

    await expect(
      updateAllChildrenSlugs(client, 'model', 'root', 'slug', 'new'),
    ).rejects.toThrow('stale version');

    await new Promise((resolve) => setTimeout(resolve, 20));
    // The four requests in flight when the failure arrived, and no others
    expect(update.mock.calls.length).toBeLessThanOrEqual(7);
  });
});
