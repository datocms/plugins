import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { Dump, readAll } from './reader';

async function zip(files: Record<string, string>): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter());
  for (const [name, text] of Object.entries(files))
    await writer.add(name, new TextReader(text));
  return writer.close();
}

const manifest = (version = 1) =>
  JSON.stringify({ format: 'datocms-project-dump', version, counts: {} });
const schema = JSON.stringify({ site: { data: {} }, workflows: [] });

describe('Dump', () => {
  it('reads the manifest, the JSON lines in order, and asset files', async () => {
    const dump = await Dump.open(
      await zip({
        'manifest.json': manifest(),
        'schema.json': schema,
        'records/000002.jsonl': '{"id":"c"}\n',
        'records/000001.jsonl': '{"id":"a"}\n{"id":"b","text":"è"}\n',
        'assets/u1/photo.jpg': 'bytes',
      }),
    );
    expect(dump.manifest.version).toBe(1);
    expect(await readAll(dump, 'records')).toEqual([
      { id: 'a' },
      { id: 'b', text: 'è' },
      { id: 'c' },
    ]);
    expect(await readAll(dump, 'uploads')).toEqual([]);
    expect(await (await dump.asset('u1'))?.text()).toBe('bytes');
    expect(await dump.asset('u2')).toBeNull();
    await dump.close();
  });

  it('refuses a file that is not a dump it can read', async () => {
    await expect(Dump.open(new Blob(['hello']))).rejects.toThrow(
      'This file is not a zip archive.',
    );
    await expect(Dump.open(await zip({ 'a.txt': 'x' }))).rejects.toThrow(
      'it has no manifest.json',
    );
    await expect(
      Dump.open(await zip({ 'manifest.json': manifest(2), 'schema.json': schema })),
    ).rejects.toThrow('format version 2');
  });
});
