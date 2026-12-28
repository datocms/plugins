# Project Exporter

Export a DatoCMS environment straight from the dashboard: as a project dump, which the plugin can import into an empty project that has the same schema, with every ID kept, or as JSON, CSV, XML or XLSX files and an asset ZIP for reading your content in other tools.

![The Project Exporter settings: the Asset files choice set to Without asset files and the Export project dump button, the Import a project dump section with its Choose a dump button and drop area, and a collapsed Other export formats section](docs/plugin-settings.png)

- **Project dumps**: every record (current and published versions), asset and asset folder in one zip.
- **With or without asset files**: store each asset's file too, so a dump can bring back deleted assets.
- **Import a dump**: bring its records, assets and asset folders into an empty project with the same schema, with the same IDs, after checks that say what is in the way.
- **Other formats**: every record as JSON, CSV, XML or XLSX, every asset as a ZIP, or only the records of some models or of a text search.
- **One record at a time**: download a record from its own sidebar.
- **Large exports**: files are written to disk, not to the browser's memory, and an export with more than about 9 GB of assets goes straight to your downloads.
- **Exports are read-only**: only the import writes content, and only into an environment that has none.

## Installation

Install **Project Exporter** from **Configuration → Plugins** and, when asked, let it act on behalf of the logged-in user: it reads your content, and writes it during an import, with your own permissions. Its settings page holds the exports and the import, and every record gets a **Record downloader** panel in its sidebar. There's nothing to configure.

## Export a project dump

1. Open **Configuration → Plugins → Project Exporter** in the environment you want to export.
2. Under **Asset files**, choose **Without asset files** or **With asset files**.
3. Click **Export project dump** and keep the page open until the download starts. With more than about 9 GB of asset files, [keep it open until the export ends](#large-exports).

The progress bar shows each step, and **Cancel export** stops it.

<img src="https://raw.githubusercontent.com/datocms/plugins/master/project-exporter/docs/export-progress.png" width="710" alt="An export in progress: a progress bar at 66% reading Downloading asset files (38/108)..., the note Keep this page open until the download starts, and a Cancel export button">

When it's done, the dump downloads as one zip, such as `1791556200_main.dump-records.zip`, and a notice sums it up: "Project dump … exported: 82 records and 108 assets." Without asset files, the dump holds asset metadata and URLs only, so it can't bring back an asset deleted from the project.

A project hands out the original file of a video only while **Block serving URLs for raw video assets** is off in its **Asset CDN settings**, and it is on by default. With it on, a dump with asset files holds each video's streaming copy, which is another encoding of the same video and can be of lower quality, and the notice says how many. To export the originals, turn the setting off for the time of the export; it takes about a minute to apply.

### Large exports

With more than about 9 GB of asset files (less on a small disk), a project dump or an asset ZIP is too big for the storage a browser gives the plugin. Your browser then saves the file while the plugin writes it, so the download starts early and lasts as long as the export:

<img src="https://raw.githubusercontent.com/datocms/plugins/master/project-exporter/docs/large-export.png" width="700" alt="A large export in progress: the warning Keep this page open until the export ends, a progress bar at 23% reading Downloading asset files (2/24)..., 48MB of about 1.1GB saved, and a Cancel export button">

- **Follow the progress in the plugin**, which shows how much is saved out of an estimated total. The browser's download list can't tell the final size or the time left.
- **Keep the plugin's page open until the export ends.** Closing or reloading the tab, or opening another DatoCMS page in it, stops the export. Most browsers ask before closing or reloading the tab, but not before you open another DatoCMS page.
- **Delete the unfinished file** if the export fails or is cancelled: it can't be opened or resumed.

## Import a project dump

The import brings the content of a dump into **an empty project with exactly the same schema**: every record, asset and asset folder, with the same IDs, publication states and positions it had in the source project. Links, references and anything outside DatoCMS that stores a record or asset ID keep working.

![The Project Exporter settings in an empty environment after a dump was chosen: its export date, 31 records, 23 assets and 3 asset folders, three passed checks (the dump is complete, the schema is the same, the environment has no content) and the Import button](docs/import-checks.png)

### Before you start

The destination needs the same locales, models, block models, fields and workflows as the dump, with the same IDs, and no content. The way to get one is to [duplicate the source project](https://www.datocms.com/docs/plans-pricing-and-billing/duplicate-delete#duplicate-project) with the schema only: the copy comes with this plugin installed.

The import does not merge content into a project that already has some, and it does not create or change models and fields. If the project has a record or an asset, or its schema differs from the dump's, the import does not start and the plugin says what is in the way.

A project duplicated with the schema only comes with the asset folders of the source project. That is expected: the import uses the folders the dump has too, and creates the missing ones.

### Run the import

1. In the source project, export a project dump, with or without asset files.
2. In the destination project, open **Configuration → Plugins → Project Exporter** in the environment to fill.
3. Under **Import a project dump**, click **Choose a dump**, or drop the zip there.
4. Read the checks. A **Problem** has to be solved before the import can start; a **Warning** tells you what will be different.
5. Click **Import**, confirm, and keep the page open until it ends.

<img src="https://raw.githubusercontent.com/datocms/plugins/master/project-exporter/docs/import-progress.png" width="690" alt="An import in progress: the bar at step 2 of 4, Uploading assets, 20 of 23, a note to keep the page open and the Cancel import button">

The progress bar shows the step in progress: asset folders, assets, records, then the changes that need every record to exist. **Cancel import** stops it; what was imported until then stays in the environment.

An import that stops halfway, cancelled or failed, cannot be resumed: delete what it left (or start from a fresh empty environment) and import again. A sandbox environment is the safest place to import, because it can be deleted and forked again.

A dump without asset files holds only the address of each file, so the import downloads them from the source project, which must still exist. A dump with asset files needs nothing from the source project.

### What the checks look for

When a check finds a problem, **Import** stays disabled. Solve it, then click **Check again**.

<img src="https://raw.githubusercontent.com/datocms/plugins/master/project-exporter/docs/import-refused.png" width="690" alt="A dump refused in an environment that has content: the message This dump cannot be imported here with a link to duplicate the source project, the Problem that the environment has 31 records and 23 assets, two passed checks, and the Import button disabled next to Check again">

- **The dump is complete**: it holds as many records, assets and folders as it says, every record's links and assets are in it, and no block is missing its content.
- **Same schema**: every difference is listed, model by model and field by field.
- **Empty environment**: no records, no assets, and no asset folders other than the dump's own.
- **Same handling of dates**: the two projects read dates and times the same way (the *Improved API timezone management* update, and the project time zone where that update is off). Otherwise every date would shift.
- **Room in the plan**: no asset is larger than the plan allows for one file, no record has more blocks or deeper nesting than it allows and, where the project tells, the records and the storage fit.
- **Your role** can create and publish everything.
- **Records the API would refuse**, which have to be fixed in the source project before exporting again:
  - records that are not valid for the current schema, for example because a field became required after they were saved;
  - records that share a value in a field that must be unique;
  - published records that link to a record that is not published;
  - more than one record in a single-instance model;
  - records that link to each other in a loop through required fields.

### What comes back, and what does not

Kept as in the source project:

- record, block, asset and asset folder IDs;
- every field value in every locale, nested blocks and Structured Text included;
- draft, published and published-with-changes states, with both versions of a record;
- creation and first publication dates;
- workflow stages, tree structure and manual ordering;
- asset files, byte for byte, with their metadata, tags, authors, notes and folders.

![An imported article open in the destination: the article list keeps the published, draft and changed states, and the record has its cover image, slug, excerpt and author link](docs/imported-content.png)

Different on purpose, or not possible through the API:

- **Scheduled publications and unpublishings** are not imported. The checks tell you how many the dump has.
- **Update and publication dates, version history and creators** are those of the import. The API can set a creator only to someone who exists in the destination, and a duplicated project gets new collaborators and API tokens.
- **Empty booleans**: in a project without the *Improved boolean fields* update, a boolean field that was never set reads as `false` after the import, because the API stores an empty boolean as `false`.
- **Numeric IDs**: older projects have records and assets with numeric IDs, which the API does not accept for new content. Each of those gets a new ID, every link and reference to it is updated, and when the import ends you can download a CSV with each old ID next to its new one. Download it before leaving the screen.
- **Videos**: a project hands out the original file of a video only while **Block serving URLs for raw video assets** is off in its **Asset CDN settings**, and it is on by default. With it on, a dump with asset files already holds the streaming copy of each video, and a dump without them makes the import download that copy. It is another encoding of the same video and can be of lower quality; the plugin says how many videos it exported that way, tells you before an import that downloads them, and lists them afterwards. To keep the originals, turn the setting off in the source project for the time of the export or the import; it takes about a minute to apply. A video's poster frame is set once the destination has processed the video; if its plan has no video processing, the plugin lists the videos left without one.
- **Webhooks** of the destination project are called for every imported record and asset. Disable them first if that is not wanted.

## Export in other formats

Open **Other export formats**, at the bottom of the plugin settings, to export files for other tools. Only a project dump can be imported.

<img src="https://raw.githubusercontent.com/datocms/plugins/master/project-exporter/docs/other-formats.png" width="710" alt="The Other export formats section: Record format set to CSV, Download records and Download assets buttons, Blog Post and Author picked under Records of some models, and pricing typed under Records matching a text search">

- **Record format**: JSON, CSV, XML or XLSX. Your choice is saved, and the record sidebar uses it too.
- **Download records**: one file with every record.
- **Download assets**: one zip with every asset file.
- **Records of some models**: pick the models, then click **Download records of the selected models**.
- **Records matching a text search**: type the text, then click **Download matching records**.

A notice tells you how many records each file holds, for example "Completed export: 21 records in allDatocmsRecords.2026-11-12T09-30-29.054Z.csv."

## Download a single record

Open a record and click **Download this record** in the **Record downloader** panel of its sidebar. The file uses the record format chosen in the plugin settings. Save a new record before you download it.

![A blog post open in the editor, with the sidebar's Record downloader panel and its Download this record button below Record info, Published version, Publishing schedule, Links and Revision history](docs/record-panel.png)

## What's in the files

A project dump is a zip of JSON Lines:

```
1791556200_main.dump-records-assets.zip
├── manifest.json             format, plugin version, project, environment, locales, counts
├── schema.json               the site with its models and fields, and the workflows, as the CMA returns them
├── records/000001.jsonl …    one record per line: {"id", "current", "published"}
├── uploads/000001.jsonl …    one upload per line
├── upload-collections/…      one folder per line
└── assets/<id>/<filename>    asset files, only in a dump with asset files
```

Record versions are the CMA's resources exactly as `GET /items?nested=true` returns them, with scheduled publication and unpublishing in the current version's `meta`. Asset files are the originals, checked against their MD5. A video whose original the project blocks is stored as its streaming copy (`https://stream.mux.com/<mux_playback_id>/<mux_mp4_highest_res>.mp4`), which has neither the `md5` nor the `size` of its upload.

The other formats are not dumps. A JSON file holds the `records` as the Content Management API returns them, nested blocks included, plus:

- `manifest`: the source project, environment, locales and filters used;
- `schema`: models, fields, and maps from their IDs to API keys;
- `projectConfiguration`: site settings, fieldsets, menus, model filters, plugins, workflows, roles, webhooks, build triggers and scheduled publications;
- `referenceIndex`: every link, asset, block and Structured Text reference in the records, with its JSON path.

CSV, XML and XLSX files hold only the records. In CSV and XLSX, each top-level record property gets a column, and localized values, blocks and other nested data are stored as JSON inside the cell.

Big record exports are split into parts and download as one ZIP with every part and a `.manifest.json` listing them. In a split JSON export, every part repeats the schema and configuration, and reference paths point into that part's `records`. Configuration the plugin couldn't read is listed in `projectConfiguration.warnings`.

The asset ZIP names files `u_<uploadId>__<filename>` and includes a `manifest.json` that maps every file to its upload ID, filename and metadata. Assets that can't be downloaded are left out and listed in its `failedAssets`. Videos stored as their streaming copy, because the project blocks their original files, are listed by upload ID in its `streamingCopies`. To rebuild a project from these files, import the assets first and map old upload IDs to new ones, then create the records, then resolve links with `referenceIndex`.

## Good to know

- **Permissions**: a dump needs a role that can read every record and asset of the environment, and an import a role that can create and publish all of them. The plugin refuses to write a dump that would be incomplete.
- **Disk space**: exports are assembled in the browser's private storage for the plugin. Leave free disk space for about twice the export: the browser copies the finished file to your downloads, and the plugin's copy is removed when the next export starts. A [large export](#large-exports) needs only its own size, plus its largest asset.
- **Keep content still**: the plugin reads live data, so avoid editing content while an export runs. A dump stops with an error when it notices a change, such as a record count that moves, rather than writing an inconsistent dump.
- **Never-published records**: the files in other formats leave out records that were never published. A project dump and **Download this record** include them.
- **XLSX limit**: a cell can't hold more than 32,767 characters. If a record has a longer value, the XLSX export stops with an error rather than cut it: use another format.
- **Browsers**: exports need a recent version of Chrome, Edge, Firefox or Safari. Use a normal window: private ones can limit or block the storage an export needs. A cancelled or failed export downloads nothing, except a [large one](#large-exports), which can leave an unfinished file.

## Development

```sh
npm ci
npm run dev       # local dev server, to use with a private plugin pointed at it
npm run test:ci
npm run build     # type check and production build
```

`AGENTS.md` describes how the import works and the API rules it relies on.

## License

MIT
