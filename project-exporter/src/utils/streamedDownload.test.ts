// @vitest-environment node

import { BlobReader, TextReader, ZipReader } from '@zip.js/zip.js';
import { installDownloadWorker } from '../test/downloadWorker';
import { MemoryWorkspace } from '../test/memoryWorkspace';
import {
  DOWNLOAD_START_TIMEOUT_MS,
  type StreamedDownload,
  startStreamedDownload,
} from './streamedDownload';
import {
  MAX_WORKSPACE_BYTES,
  openZipOutput,
  UnfinishedDownloadError,
  workspaceCapacity,
} from './zipOutput';

const started = async (filename = 'dump.zip'): Promise<StreamedDownload> => {
  const download = await startStreamedDownload(filename);
  if (!download) throw new Error('The download did not start.');
  return download;
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('sends what is written to a file download, from the narrowest scope', async () => {
  const { register, responses } = installDownloadWorker();
  const { writable } = await started('dump é.zip');
  const writer = writable.getWriter();
  const body = responses[0].text();
  await writer.write(new TextEncoder().encode('one '));
  await writer.write(new TextEncoder().encode('two'));
  await writer.close();

  expect(await body).toBe('one two');
  expect(responses[0].headers.get('Content-Disposition')).toBe(
    "attachment; filename*=UTF-8''dump%20%C3%A9.zip",
  );
  expect(register.mock.calls[0][1].scope).toBe(
    'https://cdn.test/plugin@1.0.0/build/download/',
  );
});

test('waits for the browser once the worker holds enough', async () => {
  const { responses } = installDownloadWorker();
  const { writable } = await started();
  const writer = writable.getWriter();
  const chunk = new Uint8Array(1024 * 1024);
  let written = 0;
  const writing = (async () => {
    for (let index = 0; index < 8; index++) {
      // biome-ignore lint/performance/noAwaitInLoops: The test counts the writes that go through.
      await writer.write(chunk);
      written++;
    }
    await writer.close();
  })();
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(written).toBeLessThan(3);

  const bytes = await responses[0].arrayBuffer();
  await writing;
  expect(bytes.byteLength).toBe(8 * chunk.byteLength);
});

test('stops the export when the download is cancelled from the browser', async () => {
  const { responses } = installDownloadWorker();
  const { writable } = await started();
  const writer = writable.getWriter();
  await responses[0].body?.cancel();
  await new Promise((resolve) => setTimeout(resolve, 10));

  await expect(writer.write(new Uint8Array(1))).rejects.toThrow(
    'The download was stopped from the browser, so the export stopped.',
  );
});

test.each([
  ['the export fails', ({ abort }: StreamedDownload) => abort()],
  [
    'the page goes away',
    (_download: StreamedDownload, page: EventTarget) =>
      page.dispatchEvent(new Event('pagehide')),
  ],
])('fails the file when %s', async (_when, end) => {
  const { responses, page } = installDownloadWorker();
  const download = await started();
  const body = responses[0].text();
  end(download, page);
  await expect(body).rejects.toThrow('The export stopped.');
});

test('keeps the worker alive, and gives up a page that no longer answers', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const { responses, sent } = installDownloadWorker();
  await started();
  const tick = async () => {
    await vi.advanceTimersByTimeAsync(10_000);
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  const body = responses[0].text();
  const failed = expect(body).rejects.toThrow('The export page is gone.');
  for (let index = 0; index < 10; index++) {
    // biome-ignore lint/performance/noAwaitInLoops: Each ping is answered before the next.
    await tick();
  }
  expect(sent.filter((type) => type === 'alive')).toHaveLength(10);

  // With no turn of the event loop in between, the page answers nothing.
  vi.advanceTimersByTime(70_000);
  await failed;
});

test('is not used without service workers, or when the worker does not start', async () => {
  vi.stubGlobal('navigator', {});
  expect(await startStreamedDownload('dump.zip')).toBeNull();

  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { register } = installDownloadWorker();
  register.mockRejectedValueOnce(new DOMException('Denied', 'SecurityError'));
  expect(await startStreamedDownload('dump.zip')).toBeNull();

  vi.useFakeTimers();
  register.mockReturnValueOnce(new Promise(() => undefined));
  const late = startStreamedDownload('dump.zip');
  await vi.advanceTimersByTimeAsync(DOWNLOAD_START_TIMEOUT_MS);
  expect(await late).toBeNull();
});

test('a streamed zip is complete, and leaves the workspace alone', async () => {
  const { responses } = installDownloadWorker();
  const workspace = new MemoryWorkspace();
  const output = await openZipOutput(workspace.asWorkspace(), 'dump.zip', true);
  const file = responses[0].blob();
  await output.zip.add('a.txt', new TextReader('hello'), { level: 0 });
  await output.zip.close();
  await output.deliver();

  const blob = await file;
  const entries = await new ZipReader(new BlobReader(blob)).getEntries();
  expect(entries.map((entry) => entry.filename)).toEqual(['a.txt']);
  expect(output.transfer(2048)).toEqual({
    filename: 'dump.zip',
    writtenBytes: blob.size,
    estimatedBytes: 2048,
  });
  expect(workspace.files.size).toBe(0);
  expect(workspace.downloads).toEqual([]);
});

test('a streamed zip that fails says that its file is unfinished', async () => {
  const { responses } = installDownloadWorker();
  const workspace = new MemoryWorkspace();
  const output = await openZipOutput(workspace.asWorkspace(), 'dump.zip', true);
  const body = expect(responses[0].text()).rejects.toThrow();
  const error = await output.fail(new Error('Asset 1 is missing.'));

  await body;
  expect(error).toBeInstanceOf(UnfinishedDownloadError);
  expect(error).toMatchObject({
    message:
      'Asset 1 is missing. If your downloads hold an unfinished dump.zip, delete it.',
  });
  expect(workspace.clears).toBe(1);
});

test('a zip that is not large is assembled in the workspace', async () => {
  const { register } = installDownloadWorker();
  const workspace = new MemoryWorkspace();
  const output = await openZipOutput(
    workspace.asWorkspace(),
    'dump.zip',
    false,
  );
  await output.zip.close();
  await output.deliver();

  expect(register).not.toHaveBeenCalled();
  expect(output.transfer(null)).toBeUndefined();
  expect(workspace.downloads.map(({ name }) => name)).toEqual(['dump.zip']);
});

test.each([
  ['no estimate', undefined, MAX_WORKSPACE_BYTES],
  ['a usual disk', { quota: 10 * 1024 ** 3, usage: 0 }, MAX_WORKSPACE_BYTES],
  ['a small disk', { quota: 5e9, usage: 1e9 }, 3.4e9],
])('the workspace takes less than the limit of the browser: %s', async (_case, estimate, expected) => {
  vi.stubGlobal('navigator', {
    storage: estimate && { estimate: async () => estimate },
  });
  expect(await workspaceCapacity()).toBe(expected);
});
