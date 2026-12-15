/**
 * Runs requests side by side, a few at a time.
 *
 * @module utils/parallel
 */

/**
 * Runs `fn` on every item, a few at a time. After an error it starts no other
 * item, and waits for the ones that are running before it throws.
 */
export async function inParallel<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  const queue = items.values();
  const errors: unknown[] = [];
  const worker = async () => {
    for (const item of queue) {
      if (errors.length > 0) return;
      try {
        await fn(item);
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  if (errors.length > 0) throw errors[0];
}
