import { DOWNLOAD_URL_LIFETIME_MS } from './exportRuntime';

const WORKER_FILE = 'download-worker.js';
const WORKER_SCOPE = 'download/';
export const DOWNLOAD_START_TIMEOUT_MS = 10_000;

/** What public/download-worker.js sends to the page. */
type WorkerMessage = {
  type:
    | 'announced'
    | 'started'
    | 'pull'
    | 'ping'
    | 'closed'
    /** The user stopped the download from the browser. */
    | 'cancelled';
};

export type StreamedDownload = {
  /** What is written here goes to the file. Closing it ends the download. */
  writable: WritableStream<Uint8Array>;
  /** Makes the browser give up the unfinished file. */
  abort: () => void;
};

export class DownloadStoppedError extends Error {
  constructor() {
    super('The download was stopped from the browser, so the export stopped.');
    this.name = 'DownloadStoppedError';
  }
}

/** Registers the worker and resolves once it can answer requests. */
const activeWorker = async (): Promise<{
  worker: ServiceWorker;
  scope: string;
}> => {
  const registration = await navigator.serviceWorker.register(
    new URL(WORKER_FILE, document.baseURI),
    { scope: new URL(WORKER_SCOPE, document.baseURI).href },
  );
  const worker =
    registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error('The download worker is not available.');
  await new Promise<void>((resolve, reject) => {
    const check = () => {
      if (worker.state === 'activated') resolve();
      else if (worker.state === 'redundant')
        reject(new Error('The download worker was replaced.'));
    };
    worker.addEventListener('statechange', check);
    check();
  });
  return { worker, scope: registration.scope };
};

/** Requests `url` in a hidden frame: the answer is a file, so it downloads. */
const requestInFrame = (url: string): HTMLIFrameElement => {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = url;
  document.body.append(frame);
  return frame;
};

const start = async (
  filename: string,
  port: MessagePort,
  workerPort: MessagePort,
): Promise<StreamedDownload> => {
  const { worker, scope } = await activeWorker();
  const id = crypto.randomUUID();
  let frame: HTMLIFrameElement | undefined;
  let failure: Error | undefined;
  let requestedChunks = 0;
  let wake = () => {};
  const received = new Set<WorkerMessage['type']>();
  port.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
    received.add(data.type);
    if (data.type === 'pull') requestedChunks++;
    else if (data.type === 'cancelled') failure = new DownloadStoppedError();
    else if (data.type === 'ping') {
      port.postMessage({ type: 'pong' });
      worker.postMessage({ type: 'alive' });
    }
    wake();
  };
  /** Waits until `isReady`, or throws what ended the download. */
  const until = async (isReady: () => boolean) => {
    while (!failure && !isReady()) {
      // biome-ignore lint/performance/noAwaitInLoops: Each message from the worker is a reason to look again.
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
    if (failure) throw failure;
  };
  const onPageHide = () => port.postMessage({ type: 'abort' });
  const release = () => {
    window.removeEventListener('pagehide', onPageHide);
    // The browser can still be reading the last bytes.
    setTimeout(() => {
      frame?.remove();
      port.close();
    }, DOWNLOAD_URL_LIFETIME_MS);
  };

  worker.postMessage({ type: 'announce', id, filename }, [workerPort]);
  await until(() => received.has('announced'));
  frame = requestInFrame(`${scope}${id}`);
  await until(() => received.has('started'));
  window.addEventListener('pagehide', onPageHide);

  return {
    writable: new WritableStream<Uint8Array>({
      write: async (chunk) => {
        await until(() => requestedChunks > 0);
        requestedChunks--;
        port.postMessage({ type: 'chunk', chunk });
      },
      close: async () => {
        port.postMessage({ type: 'close' });
        await until(() => received.has('closed'));
        release();
      },
    }),
    abort: () => {
      failure ??= new Error('The export stopped.');
      wake();
      port.postMessage({ type: 'abort' });
      release();
    },
  };
};

/**
 * Starts a file download whose bytes are written afterwards, so a file of any
 * size needs neither memory nor browser storage. The browser asks for each
 * chunk, so a slow disk or a paused download slows the export down.
 *
 * Resolves with null where the browser does not allow it, for example when it
 * blocks service workers in private windows.
 */
export const startStreamedDownload = async (
  filename: string,
): Promise<StreamedDownload | null> => {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return null;
  const { port1, port2 } = new MessageChannel();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      start(filename, port1, port2),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('The download did not start in time.')),
          DOWNLOAD_START_TIMEOUT_MS,
        );
      }),
    ]);
  } catch (error) {
    // A download that starts later than this ends at once.
    port1.postMessage({ type: 'abort' });
    console.warn('Project Exporter plugin: the export is not streamed.', error);
    return null;
  } finally {
    clearTimeout(timer);
  }
};
