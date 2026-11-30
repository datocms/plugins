# Asset Localization Checker

See at a glance whether an image has its title and alt text in every language of the record, right under the image field.

![An author record with the Asset Localization Checker under its Picture field: title and alt text are set in most languages, while the Spanish title and the German alt text are missing](docs/record-checker.png)

- **One line under the image**: says which languages are missing a title or alt text, like "Title missing in Spanish", or that everything is set.
- **Every language at a glance**: open the line to see each language's title and alt text side by side.
- **Fix it on the spot**: open the asset, or the field's own metadata, right from the check.
- **Required or optional**: follows the field's alt text and title validation.
- **No setup**: it appears under every single-asset field.

## Installation

1. Install the plugin. It asks to make API calls on behalf of the current user: it reads the asset's title and alt text with them.
2. There is nothing to configure. The check appears under every **Single Asset** field of the project.

Without that permission, the plugin shows a notice asking a project admin to grant it in the plugin settings.

## Check an image

Open a record and look under its single-asset field. One line sums up the image across the record's languages:

| Line | What it means |
|---|---|
| Green dot, **Title and alt text set in all 5 locales** | Every language has a title and an alt text. |
| Amber dot, for example **Title missing in Spanish** | Some languages are missing a title or alt text that the field doesn't require. |
| Red dot | A value that the field requires is missing in some languages. |

The line names up to three languages, and counts them when more are missing (**Alt text missing in 4 of 5 locales**).

Click the line to see the details: one row per language, with its title and alt text, or **Missing**. The language you are editing has a **Current** tag, and a column says **(required)** when the field's **Require alt and/or title** validation asks for it. DatoCMS only checks the main language for a field that isn't localized, so the plugin is how you see the others.

When the field sets its own title or alt text, that value replaces the asset's default in every language, and a note under the details says so.

## Fix a missing value

- **Edit asset**, under the details, opens the asset's details. Pick the language under **Default metadata**, fill in the title or alt text, and save. The check updates when you close the details.
- **Edit field metadata** shows up when the field sets its own title or alt text. It opens the metadata of this field, where you can change or clear it.

![The title of Michael Carter's picture overridden in the field for every language, with an Edit field metadata button on each row, and the alt text set in English](docs/field-override.png)

## Good to know

- **Single-asset fields only.** Gallery fields (multiple assets) aren't checked.
- **Only the record's languages.** A record that uses fewer languages than the project shows only those.
- **Changes made elsewhere** (for example in the Media area) show the next time the record opens.

## Development

```bash
npm install
npm run dev     # local development server
npm run build   # type check and production build
```

See the [DatoCMS plugin SDK documentation](https://www.datocms.com/docs/plugin-sdk) for how to run a plugin from a local server.
