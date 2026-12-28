# Project Exporter streams large exports through a service worker

## Context

`project-exporter` assembles a zip in the browser's private file system (OPFS) and downloads it once complete. Browsers limit that storage: Firefox gives a site 10 GiB, or 10% of a smaller disk. A customer with 15 GB of assets got "Quota exceeded" near the end of every export, and nothing was downloaded. The finished file also needs its size twice on disk, because the browser copies it.

## Decision

1. An export whose assets fit in `workspaceCapacity()` (9 GB, or 85% of the free quota the browser reports, if less) is assembled in OPFS as before.
2. A larger one is streamed. `public/download-worker.js`, a service worker, answers a request with an attachment, and the plugin feeds its body while it writes the zip. Only the asset in progress is stored, so that it can be checked and retried before its bytes are sent.
3. If the stream does not start, the export uses OPFS, and running out of storage gives a message that says what to do.

## Rejected options

- **Write to a folder or file the user picks** (`showDirectoryPicker`, `showSaveFilePicker`): Chrome refuses both in a cross-origin frame, which is where plugins run, and Firefox and Safari do not have them.
- **Several zips of 1 GB**: the browser does not tell when a download has been saved, so a part cannot be deleted safely to make room; users would get many files, and the import would have to read them all.
- **Stream every export**: a failed stream leaves an unfinished file, and the page must stay open until the end. Small exports avoid both.
- **Ask for persistent storage**: it raises only Firefox's limit, with a permission prompt, and still needs twice the disk space.

## Consequences

- An export can be larger than the browser's storage.
- Closing the page stops a streamed export, which cannot be resumed. The plugin warns on screen and with `beforeunload`; it cannot stop the user from opening another page of the CMS, and WebKit did not show the prompt in our tests.
- The worker's scope stays `download/`: plugins can share an origin.
- The page must keep answering the worker's pings, or the browser stops the worker during a long export.
