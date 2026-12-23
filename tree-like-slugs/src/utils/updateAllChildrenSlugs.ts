import type { Client } from '@datocms/cma-client-browser';

/** A slug field value: a string, or one string per locale when localized. */
export type SlugValue = string | Record<string, string | null> | null;

type LocalizedSlug = Record<string, string | null>;

function isLocalizedSlug(value: unknown): value is LocalizedSlug {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withPrefix(prefix: unknown, childSlug: unknown): string | null {
  if (typeof prefix !== 'string' || typeof childSlug !== 'string') return null;
  // Keep only the child's own segment (the part after the last "/")
  return `${prefix}/${childSlug.slice(childSlug.lastIndexOf('/') + 1)}`;
}

/**
 * Computes a child's slug under the parent's new slug. A missing slug (or a
 * missing locale) yields null, which stops inheritance on that branch.
 */
export function inheritSlug(
  childSlug: unknown,
  parentSlug: SlugValue,
): SlugValue {
  if (!isLocalizedSlug(parentSlug)) return withPrefix(parentSlug, childSlug);
  if (!isLocalizedSlug(childSlug)) return null;
  return Object.fromEntries(
    Object.entries(parentSlug).map(([locale, prefix]) => [
      locale,
      withPrefix(prefix, childSlug[locale]),
    ]),
  );
}

/** Returns the value to write to the child, or undefined if nothing changes. */
function slugUpdate(current: unknown, next: SlugValue): SlugValue | undefined {
  if (!isLocalizedSlug(next)) {
    return next !== null && next !== current ? next : undefined;
  }
  if (!isLocalizedSlug(current)) return undefined;
  const changes = Object.entries(next).filter(
    ([locale, value]) => value !== null && current[locale] !== value,
  );
  // Send every locale so unaffected locales are preserved
  return changes.length > 0
    ? { ...current, ...Object.fromEntries(changes) }
    : undefined;
}

function isEmpty(slug: SlugValue): boolean {
  return isLocalizedSlug(slug)
    ? Object.values(slug).every((value) => value === null)
    : slug === null;
}

/**
 * A big tree takes one request per record to list its children and one to
 * save its slug, and the editor's save waits for all of them. A few requests
 * at a time keep that wait short and stay far from the API rate limit.
 */
const MAX_CONCURRENT_REQUESTS = 4;

type Run = {
  client: Client;
  modelId: string;
  slugFieldKey: string;
  /** Every record reached so far: reaching one twice means a cycle */
  visited: Set<string>;
  /** Sends a request as soon as one of the slots is free */
  request: <T>(send: () => Promise<T>) => Promise<T>;
};

/**
 * Gives out a fixed number of request slots. After `stop`, requests that are
 * still waiting are refused: once a request fails the save is blocked, so the
 * rest of the tree is left as it is, as when records were updated one by one.
 */
function createRequestQueue(maxConcurrent: number) {
  let active = 0;
  let stopped = false;
  const waiting: Array<() => void> = [];

  async function request<T>(send: () => Promise<T>): Promise<T> {
    if (active < maxConcurrent) {
      active += 1;
    } else {
      // The slot is handed over by the request that finishes
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    }

    try {
      if (stopped) {
        throw new Error('The update of the child slugs was interrupted.');
      }
      return await send();
    } finally {
      const next = waiting.shift();
      if (next) {
        next();
      } else {
        active -= 1;
      }
    }
  }

  return {
    request,
    stop() {
      stopped = true;
    },
  };
}

async function updateChildren(
  run: Run,
  parentId: string,
  parentSlug: SlugValue,
): Promise<void> {
  const { client, modelId, slugFieldKey, visited } = run;

  // Collect every page of direct children before changing any of them
  const children = await run.request(async () => {
    const page = [];
    for await (const child of client.items.listPagedIterator({
      filter: { type: modelId, fields: { parent: { eq: parentId } } },
      version: 'current',
    })) {
      page.push(child);
    }
    return page;
  });

  for (const child of children) {
    if (visited.has(child.id)) {
      throw new Error('A cycle was detected in the tree.');
    }
    visited.add(child.id);
  }

  // Each branch still saves a record before it moves on to that record's
  // children; only separate branches run side by side.
  await Promise.all(
    children.map(async (child) => {
      const current = child[slugFieldKey];
      const childSlug = inheritSlug(current, parentSlug);
      const update = slugUpdate(current, childSlug);

      if (update !== undefined) {
        await run.request(() =>
          client.items.update(child.id, {
            [slugFieldKey]: update,
            meta: { current_version: child.meta.current_version },
          }),
        );
      }

      if (!isEmpty(childSlug)) {
        await updateChildren(run, child.id, childSlug);
      }
    }),
  );
}

/**
 * Updates the slugs of every descendant of a record so that each one is
 * prefixed with its parent's slug.
 */
export default async function updateAllChildrenSlugs(
  client: Client,
  modelId: string,
  parentId: string,
  slugFieldKey: string,
  updatedSlug: SlugValue,
) {
  const queue = createRequestQueue(MAX_CONCURRENT_REQUESTS);

  try {
    await updateChildren(
      {
        client,
        modelId,
        slugFieldKey,
        visited: new Set([parentId]),
        request: queue.request,
      },
      parentId,
      updatedSlug,
    );
  } catch (error) {
    queue.stop();
    throw error;
  }
}
