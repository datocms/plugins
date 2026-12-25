# Locale-aware slugs

A slug field editor that follows the spelling conventions of each language. “Über uns” becomes `ueber-uns` in German, and “Smörgåsbord” becomes `smorgasbord` in Swedish.

![A record in German: the title is Müllers Café: Größe & Preis, and the slug is muellers-cafe-groesse-und-preis](docs/record-german.png)

It looks and works like the built-in slug editor. Only the slugs it makes from the title are different:

| Language | Title | Built-in editor | This plugin |
| --- | --- | --- | --- |
| German | Straße & Größe | `strasse-and-grosse` | `strasse-und-groesse` |
| Danish | Æblegrød på Ærø | `aeblegrod-pa-aero` | `aeblegroed-paa-aeroe` |
| French | L’été à Paris | `lete-a-paris` | `l-ete-a-paris` |
| Greek | Αθήνα | `a8hna` | `athina` |
| Ukrainian | Київ | `kiyiv` | `kyiv` |

## Installation

1. Install the plugin. It asks for no permissions.
2. Open a slug field, go to **Presentation**, and change **Field editor** to **Locale-aware slug**. If the field used the built-in editor, its URL prefix and placeholder are kept.
3. Check that **Reference field** is on in the **Validations** tab: the slug is made from that field.

Existing slugs don't change. The plugin makes a slug only while a record or block is new, or when an editor clicks the regenerate button. It never replaces a slug typed by hand.

## Which rules it uses

A localized slug uses the rules of its locale, and a regional locale such as `de-CH` falls back to its language. A slug that isn't localized uses the primary locale of the project.

- **Latin alphabet**: accents are removed, except where a language expects something else, such as `ü` → `ue` in German.
- **Cyrillic, Greek, Georgian and Armenian**: converted to Latin letters.
- **Other scripts**, such as Arabic, Chinese, Hebrew, Hindi, Japanese, Korean and Thai: no automatic slug, because a good one needs more than letter rules. Editors type their own, unless you keep the original script.

Punctuation becomes a hyphen. An `&` between spaces becomes the local “and” where the browser knows it, and is dropped otherwise.

There is often no single right spelling. The rules follow what news sites in each language do in their URLs, or the official system where those sites disagree.

## Settings

### Keep the original script

![The Presentation tab of a slug field, with a URL prefix, a placeholder and Keep the original script turned on](docs/field-settings.png)

Per field, in **Presentation**. Makes `東京-2026` from “東京 2026”, and `привет-мир` instead of `privet-mir`. Languages in the Latin alphabet don't change.

The default validation of a slug field only accepts `a-z`, `0-9`, `-` and `_`. To turn this on, first go to **Validations** and turn off **Match a specific pattern**, or use a custom pattern such as:

```
\A[\p{L}\p{M}\p{N}-]+\z
```

These slugs are often percent-encoded in URLs, so your website may have to decode the slug before it looks up the record.

### Custom replacements

For the whole project, in the plugin settings. Use your own spelling for names and terms, such as `Müller` → `muller` instead of the German `mueller`. These override the built-in language rules, and can be limited to some languages.

## Good to know

- Records created through the API don't go through the plugin.
- Slugs are cut to 80 characters, or 40 in a non-Latin script, between words where possible.
- The version history of a record shows `https://example.com/` instead of your URL prefix. The slug itself is right.

## Development

```bash
npm install
npm run dev
npm run lint && npm run test && npm run build
```

`src/slugify` is the slug engine. It doesn't depend on DatoCMS, React or the DOM, and its language rules are in `rules.ts`.

`benchmark` compares it with other libraries on pairs of real titles and URLs. It has its own `package.json`, so those libraries never reach the plugin.
