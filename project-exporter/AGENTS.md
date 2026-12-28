# Repository Guidelines

## Project Structure & Module Organization
This plugin is a React + TypeScript DatoCMS app. Keep code changes inside `src/` unless updating docs or static assets.
- `src/index.tsx`: plugin bootstrap and SDK wiring.
- `src/entrypoints/`: UI entrypoints (`ConfigScreen` with the exports, `ImportScreen` with the import of a dump and its `useImport` flow, the record sidebar panel) and one CSS module.
- `src/utils/`: export logic for records/assets and file-format builders. `projectDump.ts` writes the dump.
- `public/download-worker.js`: the service worker that streams large exports to the user's downloads, see "Large exports" below.
- `src/import/`: the import of a dump, see "Importing a dump" below.
- `docs/`: marketplace media (`cover.png`, `preview.mp4`) and the README screenshots.

Generated output goes to `build/` after a production build and should not be edited manually.

## Build, Test, and Development Commands
- `npm install`: install dependencies.
- `npm run dev`: start the Vite dev server.
- `npm run build`: type-check, then create the production bundle in `build/`.
- `npm run test:ci`: run the unit tests once with Vitest (`npm test` watches).
- `npm run prepublishOnly`: build check executed before publishing.

## Coding Style & Naming Conventions
- Use TypeScript with strict mode expectations from `tsconfig.json`.
- Prefer 2-space indentation, semicolons, and clear import grouping.
- Components and types use PascalCase (`ConfigScreen`, `AvailableFormats`).
- Functions, variables, and helpers use camelCase (`downloadAllRecords`, `loadingStatus`).
- Keep styles in CSS modules (`*.module.css`) colocated with entrypoint components.
- UI follows `datocms-react-ui` 3.1, pinned to an exact prerelease with no `overrides` entry for it: one import per entry, semantic color tokens, no leading title on the config screen, one primary button per screen.

## Testing Guidelines
- Test stack is Vitest with jsdom.
- Add tests alongside source files as `*.test.ts` or `*.test.tsx` under `src/`.
- Focus coverage on export filtering, format conversion behavior, and utility edge cases.

## Commit & Pull Request Guidelines
- Follow short, imperative commit subjects. Prefixes like `fix:`, `refactor:`, and `chore:` are consistent with existing history.
- Keep each commit focused (example: `fix: handle empty model selection in export flow`).
- PRs should include what changed and why, commands/tests executed, linked issue/task (if available), and a screenshot or short video for UI changes in config/sidebar screens.

## Security & Configuration Tips
- Do not commit tokens, exports, or project-specific secrets.
- Access DatoCMS credentials only through SDK context (`ctx.currentUserAccessToken`).
- For very large exports, mention browser limits and prefer official DatoCMS export tooling when needed.

## Large exports

`openZipOutput` (`src/utils/zipOutput.ts`) decides where a zip goes: into the workspace (OPFS, `exportWorkspace.ts`) and downloaded once complete, or, when the assets exceed `workspaceCapacity()`, streamed to a download through `streamedDownload.ts` and `public/download-worker.js`. Why, and what was ruled out: `../docs/adr/2026-12-28-project-exporter-streams-large-exports.md`.

- The worker is plain JavaScript served as is, and its scope is `download/` only: never widen it, because plugins can share an origin.
- The two sides talk through messages listed in both files: change them together.
- After a change, test in real Chromium, Firefox and WebKit, with an export longer than 5 minutes: browsers stop idle workers. Playwright's Firefox never reports an aborted streamed download; stock Firefox does.
- To stream a small export in a test, make `navigator.storage.estimate` in the plugin's frame report a small quota.

## Importing a dump

`src/import/` brings the content of a project dump (format `datocms-project-dump` v1, the one `src/utils/projectDump.ts` writes; both read the format name and version from `src/import/dump/format.ts`) into an environment that is **empty** and has **the same schema** as the dump. Records, blocks, assets and asset folders keep their IDs.

Out of scope, by decision: creating or changing the schema, merging into a project that has content, importing publication schedules. Do not add them without being asked.

```
src/import/dump/        dump format types and the zip reader (JSON lines, byte ranges, asset files)
src/import/schema/      the part of a schema that decides what records can store; differences and fingerprint
src/import/plan/        ids (numeric ID replacement), fields (walks every ID a value holds), plan (creation order, problems)
src/import/prepare.ts   opens a dump and plans it; writes nothing
src/import/preflight.ts checks a prepared dump against the destination; writes nothing
src/import/run.ts       the import itself
```

Flow: `prepare(file)` → `preflight(prepared, client, target)` → `runImport(prepared, client, options)`. In the settings screen the import is one section until a dump is chosen, then the whole screen until it ends or is cancelled.

### How the import works

1. Asset folders, parents first. A folder that is already there under the same ID is kept (and renamed or moved if it differs): a schema-only duplicate has the source's folders.
2. Assets, from the dump's files or downloaded from the source project.
3. Records in dependency order: a record is created after the records it links to, its tree parent and the sibling before it. It is created from its **published version** when it has one, then published.
4. Finishing: links that pointed forward in a loop (created empty, filled in now, republished), the current version of records with unpublished changes, workflow stages, video poster frames.
5. The counts of the destination are compared with the dump's.

Records go through `items.rawCreate` / `items.rawUpdate` with the JSON:API resources of the dump, so nothing is reshaped by the client.

### API facts the import relies on

Verified against the live API and against the API source (`datocms/api`; the file that settles each point is named where it helps). Keep them in mind before changing the order of operations.

- A project duplicated without content (`item_migration/duplicate_site.rb`, `duplicate_environment.rb`) keeps the public IDs of models, fields, fieldsets, workflows, plugins and **asset folders**, the locales, the time zone and every opt-in update flag. It has no records, no assets, and new roles, collaborators and API tokens.
- The opt-in updates of a project are in `site.meta`; the dump has the source's in `schema.json`. `improved_timezone_management` off makes the API read a date as wall-clock time in the project's time zone (`Environment::DateTimeParser`), so it must match, and the time zone too when it is off. `milliseconds_in_datetime` sets the precision dates are stored with.
- Plan limits are enforced when writing (`item/create.rb`, `concerns/api/cma/item_limits.rb`, `upload/create.rb`, `upload_requests_controller.rb`): records, blocks per record, block nesting (1 for a block of the record), record size, bytes per file, storage. `publicInfo.extras` gives blocks, nesting and bytes per file; `subscriptionLimits` gives records (`items`) and storage (`uploadable_bytes`) for projects billed per project only, and answers 422 otherwise.
- A single-instance model takes one record (`DUPLICATE_SINGLETON`).
- A creator can be set only to the project owner or to a collaborator or token of the destination (`CmaActor.from_json_api_entity`), so creators are not carried over.
- The API stores `load(value)` of each field type: an empty boolean becomes `false`, an empty string `""`.

- IDs can be chosen on creation for records, blocks, assets and folders. Numeric IDs are refused, so `Ids` replaces them and every reference follows.
- `meta.created_at` and `meta.first_published_at` are accepted on creation; `updated_at` and `published_at` are not.
- A link to a record that does not exist is refused. Publishing a record that links to a draft either fails (`UNPUBLISHED_LINK`) or publishes the draft too, by the field's `on_publish_with_unpublished_references_strategy` (`item/publish.rb`); a tree record needs its parent published (`UNPUBLISHED_PARENT`). Neither can give back the source's state, so the planner reports such a dump instead of working around it.
- The unfiltered record list and its count include block records: count with `filter[type]` of the non-block models (`contentCounts`).
- On creation the API fills `null` fields that have a default value other than `false` (`attributes/fill_with_default_values.rb`), in the record and in blocks at any depth. An update does the same for the blocks it adds. `leavesDefaultEmpty` says when the same values must be written once more.
- `meta.is_current_version_valid` and `meta.is_published_version_valid` tell which versions the API would refuse. An invalid draft is accepted only by a model with draft mode and invalid drafts both on. A unique rule added over existing duplicates is not reflected there, so the planner looks for duplicates itself.
- A workflow stage cannot be set on creation; it is set by an update at the end, by the stage's API key.
- Asset `default_field_metadata` has two shapes, and the API takes only the one its project hands out (`upload/update_manual_attrs.rb`): by field (`{ alt, title, custom_data }` by locale plus one `focal_point` and `poster_time`) when `site.meta.non_localized_focal_points` is on, by locale otherwise. `defaultMetadata` reads either into the first; `metadataPayload` writes the one the destination wants.
- `poster_time` is refused until the video has a playback ID, so it is set at the end, with retries. A project whose plan has no video processing never gets one: after one video has been waited for in vain, the others get a single try.
- Original asset files are downloaded with `skip-default-optimizations=true&svg-sanitize=false`, or the bytes differ. The assets CDN (`cloudflare-workers`, `cloudflare-worker-assets`) answers 422 for a video's original file while the project's `assets_cdn_default_settings.video.disable_serving_raw_videos` is on (the default) and the request does not come from the dashboard itself; a plugin's request never does. The streaming copy (`streamingCopyUrl`) is used then, and its size and checksum are not compared: by the import when it downloads from the source, and by both exports that write asset files (`downloadAsset` in `src/utils/assetDownload.ts`), which count those videos in their final notice. A dump's file for an upload with a `mux_playback_id` can therefore be the streaming copy.
- The dashboard's plugin frame has no `sandbox` attribute (`cms`, `PluginFrame.tsx`): file inputs, drops and downloads work as in any page.

### Import conventions

- The CMA client is built with its own automatic retry. Do not add custom retry, pacing or transports.
- A failed step throws `ImportError` with what failed and the API's own codes; the import stops at the first failure.
- Problems that make an import impossible are found by the planner or the checks, before anything is written. A new failure mode seen during an import should become a check.
- README screenshots that need a width use `<img>` with the absolute `raw.githubusercontent.com` URL on `master`; a relative `src` in raw HTML breaks on the marketplace and npm.
