// @vitest-environment node

import { ExportWorkspace, StorageFullError } from './exportWorkspace';

afterEach(() => vi.unstubAllGlobals());

test('says what to do when the browser runs out of storage', async () => {
  const quota = async () => {
    throw new DOMException('Quota exceeded', 'QuotaExceededError');
  };
  class FileHandle {
    async createWritable() {
      return new WritableStream({ write: quota });
    }
  }
  const directory = {
    getDirectoryHandle: async () => directory,
    getFileHandle: async () => new FileHandle(),
    keys: async function* () {},
  };
  vi.stubGlobal('FileSystemFileHandle', FileHandle);
  vi.stubGlobal('navigator', {
    storage: { getDirectory: async () => directory },
  });

  const workspace = await ExportWorkspace.open();
  await expect(
    workspace.writeBlob('a.zip', new Blob(['a'])),
  ).rejects.toBeInstanceOf(StorageFullError);
});
