/** Thrown into work that the user cancelled. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted)
    throw new DOMException('The import was cancelled.', 'AbortError');
}

/**
 * Runs `work` on every item, `limit` at a time. After a failure or a
 * cancellation no new item starts; the ones running finish first.
 */
export async function inParallel<T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (next < items.length && !stopped) {
      const item = items[next++];
      try {
        throwIfAborted(signal);
        // biome-ignore lint/performance/noAwaitInLoops: Each worker takes one item at a time.
        await work(item);
      } catch (error) {
        stopped = true;
        throw error;
      }
    }
  };
  const results = await Promise.allSettled(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  for (const result of results)
    if (result.status === 'rejected') throw result.reason;
}

/**
 * Like `inParallel`, for items that wait for others: an item starts only
 * once every item it waits for is done.
 */
export function inDependencyOrder<T extends { id: string; waitsFor: string[] }>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  const waiting = new Map<string, number>();
  const dependents = new Map<string, T[]>();
  const ready: T[] = [];
  for (const item of items) {
    waiting.set(item.id, item.waitsFor.length);
    if (item.waitsFor.length === 0) ready.push(item);
    for (const id of item.waitsFor) {
      const list = dependents.get(id);
      if (list) list.push(item);
      else dependents.set(id, [item]);
    }
  }
  let head = 0;
  let running = 0;
  let done = 0;
  let failure: { error: unknown } | undefined;
  return new Promise((resolve, reject) => {
    const step = () => {
      if (!failure && signal?.aborted)
        failure = {
          error: new DOMException('The import was cancelled.', 'AbortError'),
        };
      if (failure) {
        if (running === 0) reject(failure.error);
        return;
      }
      if (done === items.length) {
        resolve();
        return;
      }
      if (running === 0 && head === ready.length) {
        reject(new Error('The records wait for each other in a loop.'));
        return;
      }
      while (running < limit && head < ready.length) {
        const item = ready[head++];
        running++;
        work(item)
          .then(
            () => {
              done++;
              for (const dependent of dependents.get(item.id) ?? []) {
                const left = (waiting.get(dependent.id) ?? 0) - 1;
                waiting.set(dependent.id, left);
                if (left === 0) ready.push(dependent);
              }
            },
            (error) => {
              failure ??= { error };
            },
          )
          .finally(() => {
            running--;
            step();
          });
      }
    };
    step();
  });
}
