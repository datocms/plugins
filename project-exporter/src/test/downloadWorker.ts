import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

type Listener = (event: never) => void;

/**
 * Runs public/download-worker.js against fake browser globals. A frame that
 * asks for a URL gets the worker's answer, kept in `responses`.
 */
export const installDownloadWorker = () => {
  const listeners = new Map<string, Listener>();
  const responses: Response[] = [];
  const sent: string[] = [];
  runInNewContext(readFileSync('public/download-worker.js', 'utf-8'), {
    self: {
      addEventListener: (type: string, listener: Listener) =>
        listeners.set(type, listener),
      skipWaiting: () => undefined,
    },
    ReadableStream,
    ByteLengthQueuingStrategy,
    Response,
    URL,
    Error,
    setInterval,
    clearInterval,
  });
  const dispatch = (type: string, event: unknown) =>
    listeners.get(type)?.(event as never);

  const worker = Object.assign(new EventTarget(), {
    state: 'activated',
    postMessage: (data: { type: string }, ports: MessagePort[] = []) => {
      sent.push(data.type);
      dispatch('message', { data, ports });
    },
  });
  const register = vi.fn(
    async (_script: URL, { scope }: { scope: string }) => ({
      installing: null,
      waiting: null,
      active: worker,
      scope,
    }),
  );
  const page = new EventTarget();
  vi.stubGlobal('navigator', { serviceWorker: { register } });
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', {
    baseURI: 'https://cdn.test/plugin@1.0.0/build/index.html',
    createElement: () => ({ remove: () => undefined }),
    body: {
      append: ({ src }: { src: string }) =>
        dispatch('fetch', {
          request: { url: src },
          respondWith: (response: Response) => responses.push(response),
        }),
    },
  });
  return { register, responses, sent, page };
};
