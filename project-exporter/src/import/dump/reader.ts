import {
  BlobReader,
  BlobWriter,
  configure,
  type FileEntry,
  ZipReader,
} from '@zip.js/zip.js';
import {
  DUMP_FORMAT,
  DUMP_VERSION,
  type DumpManifest,
  isObject,
  type RawSchema,
} from './format';

// Native DecompressionStream already works off the main thread, so zip.js
// needs no worker scripts of its own.
configure({ useWebWorkers: false });

/** The chosen file is not a dump this plugin can import. */
export class DumpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DumpError';
  }
}

export type DumpLines = 'records' | 'uploads' | 'upload-collections';

/** A project dump, read in place: only the parts asked for are unzipped. */
export class Dump {
  private constructor(
    private readonly zip: ZipReader<Blob>,
    private readonly entries: Map<string, FileEntry>,
    readonly manifest: DumpManifest,
    readonly schema: RawSchema,
  ) {}

  static async open(file: Blob): Promise<Dump> {
    const zip = new ZipReader(new BlobReader(file));
    const entries = new Map<string, FileEntry>();
    try {
      for (const entry of await zip.getEntries())
        if (!entry.directory) entries.set(entry.filename, entry);
    } catch {
      throw new DumpError('This file is not a zip archive.');
    }
    const json = async (name: string): Promise<unknown> => {
      const entry = entries.get(name);
      if (!entry)
        throw new DumpError(
          `This zip is not a project dump: it has no ${name}.`,
        );
      try {
        return JSON.parse(await (await entry.getData(new BlobWriter())).text());
      } catch {
        throw new DumpError(`The dump's ${name} cannot be read.`);
      }
    };
    const manifest = await json('manifest.json');
    if (!isObject(manifest) || manifest.format !== DUMP_FORMAT)
      throw new DumpError('This zip is not a project dump.');
    if (manifest.version !== DUMP_VERSION)
      throw new DumpError(
        `This dump has format version ${String(manifest.version)}, and this plugin reads version ${DUMP_VERSION}. Update the plugin, or export the dump again.`,
      );
    return new Dump(
      zip,
      entries,
      manifest as unknown as DumpManifest,
      (await json('schema.json')) as RawSchema,
    );
  }

  /** The unzipped JSON lines entries of one kind, in order. */
  async parts(kind: DumpLines): Promise<Blob[]> {
    const names = [...this.entries.keys()]
      .filter((name) => name.startsWith(`${kind}/`) && name.endsWith('.jsonl'))
      .sort();
    const parts: Blob[] = [];
    for (const name of names) {
      const entry = this.entries.get(name);
      // biome-ignore lint/performance/noAwaitInLoops: One entry is unzipped at a time.
      if (entry) parts.push(await entry.getData(new BlobWriter()));
    }
    return parts;
  }

  /** An upload's file, when the dump was exported with asset files. */
  async asset(uploadId: string): Promise<Blob | null> {
    const prefix = `assets/${uploadId}/`;
    for (const [name, entry] of this.entries)
      if (name.startsWith(prefix)) return entry.getData(new BlobWriter());
    return null;
  }

  async close(): Promise<void> {
    await this.zip.close();
  }
}

export type Line<T> = { value: T; start: number; end: number };

/** Each JSON line of an unzipped entry, with its byte range in the entry. */
export async function* jsonLines<T>(part: Blob): AsyncGenerator<Line<T>> {
  const bytes = new Uint8Array(await part.arrayBuffer());
  const decoder = new TextDecoder();
  let start = 0;
  while (start < bytes.length) {
    let end = bytes.indexOf(10, start);
    if (end === -1) end = bytes.length;
    if (end > start)
      yield {
        value: JSON.parse(decoder.decode(bytes.subarray(start, end))) as T,
        start,
        end,
      };
    start = end + 1;
  }
}

/** Every JSON line of one kind, parsed. For the small kinds only. */
export async function readAll<T>(dump: Dump, kind: DumpLines): Promise<T[]> {
  const values: T[] = [];
  for (const part of await dump.parts(kind))
    for await (const line of jsonLines<T>(part)) values.push(line.value);
  return values;
}
