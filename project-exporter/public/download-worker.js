// Turns the chunks that the plugin's page sends into one file download, so the
// browser writes an export to disk while it is made. The page's side, and the
// messages of both, are in src/utils/streamedDownload.ts.
// Why: docs/adr/2026-12-28-project-exporter-streams-large-exports.md
//
// The worker is registered for the `download/` path only: it never sees the
// requests of the plugin's own screens.

const PING_INTERVAL_MS = 10_000;
/** Pings in a row the page can miss before its download is given up. */
const MAX_MISSED_PINGS = 6;
const QUEUE_BYTES = 1024 * 1024;

/** Downloads announced by a page and not requested yet, by ID. */
const announced = new Map();

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('message', ({ data, ports }) => {
  // The page's `alive` messages need no answer: receiving one is what keeps
  // the browser from stopping the worker in the middle of a download.
  if (data.type !== 'announce') return;
  announced.set(data.id, { filename: data.filename, port: ports[0] });
  ports[0].postMessage({ type: 'announced' });
});

self.addEventListener('fetch', (event) => {
  const id = new URL(event.request.url).pathname.split('/').pop();
  const download = announced.get(id);
  if (!download) return;
  announced.delete(id);
  event.respondWith(
    new Response(streamFrom(download.port), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(download.filename)}`,
        'X-Content-Type-Options': 'nosniff',
      },
    }),
  );
  download.port.postMessage({ type: 'started' });
});

/** The chunks sent through `port`, asked for one at a time. */
function streamFrom(port) {
  let pinging;
  let missedPings = 0;
  let chunkArrived = () => {};
  const stop = () => {
    clearInterval(pinging);
    port.onmessage = null;
    chunkArrived();
  };
  return new ReadableStream(
    {
      start(controller) {
        port.onmessage = ({ data }) => {
          missedPings = 0;
          if (data.type === 'chunk') {
            controller.enqueue(data.chunk);
            chunkArrived();
          } else if (data.type === 'close') {
            controller.close();
            stop();
            port.postMessage({ type: 'closed' });
          } else if (data.type === 'abort') {
            controller.error(new Error('The export stopped.'));
            stop();
          }
        };
        // Counted in pings and not in time, so that a computer that wakes up
        // from sleep still has its download.
        pinging = setInterval(() => {
          missedPings++;
          if (missedPings > MAX_MISSED_PINGS) {
            controller.error(new Error('The export page is gone.'));
            stop();
          } else port.postMessage({ type: 'ping' });
        }, PING_INTERVAL_MS);
      },
      pull() {
        port.postMessage({ type: 'pull' });
        return new Promise((resolve) => {
          chunkArrived = resolve;
        });
      },
      cancel() {
        stop();
        port.postMessage({ type: 'cancelled' });
      },
    },
    new ByteLengthQueuingStrategy({ highWaterMark: QUEUE_BYTES }),
  );
}
