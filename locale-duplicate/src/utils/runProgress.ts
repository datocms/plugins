import type { DuplicationProgress } from '../services/duplicationTypes';

const updateKeys = new WeakMap<DuplicationProgress, number>();
let nextUpdateKey = 0;

/** A stable React key per update, also for identical messages and times. */
export function progressUpdateKey(update: DuplicationProgress): number {
  let key = updateKeys.get(update);
  if (key === undefined) {
    key = ++nextUpdateKey;
    updateKeys.set(update, key);
  }
  return key;
}

/**
 * What a run keeps of its updates: the latest one, for the status under the
 * progress bar, and its errors, for the summary. A fixed number of errors
 * bounds memory during long runs.
 */
export class RunProgress {
  latest: DuplicationProgress | undefined;
  readonly errors: DuplicationProgress[] = [];
  totalErrors = 0;

  constructor(private readonly errorLimit = 100) {}

  add(update: DuplicationProgress) {
    const { stats: _stats, ...entry } = update;
    this.latest = entry;
    if (entry.type === 'error') {
      this.totalErrors++;
      if (this.errors.length < this.errorLimit) this.errors.push(entry);
    }
  }
}
