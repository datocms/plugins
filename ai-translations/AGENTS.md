# Repository Guidelines

## Project Structure & Module Organization
This package is a Vite + React + TypeScript DatoCMS plugin for translating localized content through external providers.

- `src/main.tsx`: registers field actions, sidebar behavior, bulk actions, modal rendering, the config screen, and the custom page.
- `src/entrypoints/Config/`: plugin settings UI, including vendor selection, prompt settings, exclusions, and feature toggles.
- `src/entrypoints/Sidebar/` (whole-record) and `src/entrypoints/CustomPage/AIBulkTranslationsPage.tsx` (bulk page) host the translation UIs; shared modals and pickers live in `src/components/` (`AITranslationsPickerModal`, `TranslationConfirmModal`, `TranslationProgressModal`) and `src/components/BulkTranslations/` (`ModelFieldPicker`, chip renderers).
- `src/utils/translation/`: provider abstraction, translation core, field-specific translators, shared guards, and vendor helpers.
- `src/prompts/`: prompt templates used by translation flows.
- `src/**/*.test.ts(x)`: Vitest coverage lives next to the code it exercises.
- `dist/`: generated plugin bundle; do not edit manually.

## Build, Test, and Development Commands
Run from `ai-translations/`:
- `npm run dev`
- `npm run build`
- `npm run lint`
- `npm run lint:fix`
- `npm run test`
- `npm run test:watch`
- `npm run coverage`

## Coding Style & Naming Conventions
- This package follows the repo-wide Biome rules; it does not use ESLint.
- Keep provider-specific code inside `src/utils/translation/providers/` and route provider selection through `ProviderFactory.ts`.
- Keep field-type behavior in the translation utility layer instead of hardcoding it in entrypoints.
- Import shared code from `src/` with the `@/` alias (`@/utils/corsProxy`). Use `./` for files of the same folder, and `../` only from a part of a feature to the feature's own folder (`Config/VendorConfigs` to `Config`, `providers` to `translation`).
- Follow the existing file style in the touched area instead of normalizing unrelated formatting.

## UI & Modals
- Style plugin UI with the semantic `--color--*` Canvas tokens so it follows the user's light/dark theme. Do not use the deprecated legacy tokens (`--base-body-color`, `--accent-color`, `--border-color`, …), `ctx.theme` colors, or hardcoded hex/rgb.
- Never call `ctx.openModal` or `ctx.openConfirm` from inside a `renderModal`: DatoCMS renders the nested dialog *behind* the current modal and the await never resolves (the UI hangs on "Working…"). Instead, have the modal `ctx.resolve(...)` its result, then open any confirm/follow-up modal from the top-level handler (`executeItemsDropdownAction`, `renderPage`, …).
- Render locale/model chips through the shared `chipOption` renderer (single source of truth in `src/components/BulkTranslations/chipOption.tsx`). Pass `classNamePrefix={CHIP_SELECT_CLASS_PREFIX}` to chip `SelectField`s so single- and multi-selects render matching chips.
- Bulk progress is structured, not stringly-typed: carry per-record data on `ProgressUpdate` (`statusText`, `recordLabel`, `itemTypeId`, `updatedAt`, `translated*/copiedLink*` field lists, `warnings`), never concatenated into `message`. `ProgressRow` (`src/components/BulkTranslations/ProgressRow.tsx`) renders each row — amber icon + "— with warnings" + a custom hover tooltip for warned records, and the title as a link (new tab) via `buildRecordEditorUrl` (`src/utils/recordUrl.ts`), which needs `ctx.site.attributes.internal_domain` + `ctx.isEnvironmentPrimary` because the plugin iframe's own origin is not the admin origin. The tooltip uses `position: fixed` at coordinates measured from the row on hover — do NOT switch it to a CSS `:hover` absolute tooltip, it gets clipped by the `.__updates` scroll container.
- The post-translation publish action must include only completed records that were actually updated and whose models have `draft_mode_active`; CMA bulk-publish requests must contain no more than 200 records each.

## Translation Workflow Notes
- Supported providers are currently OpenAI, Gemini, Anthropic, DeepL, and Yandex Translate.
- There are three main flows: field-level translation, whole-record translation, and bulk translation. Changes that affect one flow often also need review in the shared translation utilities.
- Prompt placeholders and locale handling are shared behavior; treat them as cross-cutting concerns, not one-off UI details.
- If you touch provider errors, batching, locale mapping, or translation routing, review the corresponding tests before finishing.
- Cancellation flags — and anything the long-running translation loop reads through `checkCancellation` — must live in a `useRef`, not `useState`. The loop closes over its start-time snapshot, so a state value is read stale and the run never stops cooperatively (the user clicks Cancel but records keep translating). Keep a parallel `useState` only when the UI must re-render off the flag (e.g. a "Cancelling…" button label), and write both.
- Link/Links (reference) fields are never translated — references are shared across locales. The locale-sync fallback in `buildTranslatedUpdatePayload` (`ItemsDropdownUtils.ts`) copies their source references into new locales so the update is valid. This also satisfies min-count `size` validators, which links/gallery fields use *instead of* `required` (detect via `hasMinItemsValidator`/`isReferenceField` in `SharedFieldUtils.ts`, keyed on validators, not editor names). Copies are shallow: linked records are not followed or re-translated (avoids deep/infinite recursion). Each copy is recorded as a structured `ReferenceCopy` and consolidated to one per-record warning via `summarizeReferenceCopies`.

## Testing Guidelines
- Use `npm run build` as the baseline validation step.
- Add or update Vitest coverage when changing translation logic, provider selection, locale behavior, or error normalization.
- Prefer targeted unit coverage around `src/utils/translation/` over manual-only verification for core translation behavior.
