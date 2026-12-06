import { generateId } from '@datocms/cma-client-browser';

/**
 * Older projects have numeric IDs, which the API refuses for anything new.
 * Those entities get a new ID; every other ID is kept as it is.
 */
export const isLegacyId = (id: string): boolean => /^\d+$/.test(id);

export type IdKind = 'record' | 'upload' | 'folder';

export type ReplacedId = { kind: IdKind; oldId: string; newId: string };

/**
 * The IDs entities get in the destination. Records and blocks share one
 * space; uploads and folders each have their own, as numeric IDs did.
 */
export class Ids {
  private readonly replaced = new Map<string, ReplacedId>();
  private readonly kept = new Set<string>();

  /**
   * Keeps an ID as it is, numeric or not: the entity is already in the
   * destination under it.
   */
  keep(kind: IdKind, id: string): void {
    this.kept.add(`${kind}:${id}`);
  }

  private of(kind: IdKind, id: string): string {
    const key = `${kind}:${id}`;
    if (!isLegacyId(id) || this.kept.has(key)) return id;
    let entry = this.replaced.get(key);
    if (!entry) {
      entry = { kind, oldId: id, newId: generateId() };
      this.replaced.set(key, entry);
    }
    return entry.newId;
  }

  /** The ID of a record or a block. */
  record = (id: string): string => this.of('record', id);
  upload = (id: string): string => this.of('upload', id);
  folder = (id: string): string => this.of('folder', id);

  /** Every ID that had to change, for the report. */
  list(): ReplacedId[] {
    return [...this.replaced.values()];
  }
}
