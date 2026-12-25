# Locale-aware slugs (Alpha)

A slug editor that spells slugs the way each language does. “Über uns” becomes `ueber-uns` in German, and “Smörgåsbord” becomes `smorgasbord` in Swedish.

![A record in German: the title is “10 Tipps & Tricks für köstlichen Kaffee”, and the slug is 10-tipps-und-tricks-fuer-koestlichen-kaffee](docs/record-german.png)

- **Each language's own spelling:** `ü` becomes `ue` in German but `u` in French, and `&` becomes the local word for “and”.
- **More than the Latin alphabet:** Cyrillic, Greek, Georgian and Armenian titles are converted to Latin letters.
- **Or the original script:** a field can keep `привет-мир` or `東京-2026` as it is.
- **Your own spelling:** set how names and terms are written, for all languages or only some.
- **Works like the built-in editor:** the slug follows the title of a new record, and editors can always type their own.

| Language | Title | Built-in editor | This plugin |
| --- | --- | --- | --- |
| German | Straße & Größe | `strasse-and-grosse` | `strasse-und-groesse` |
| Danish | Æblegrød på Ærø | `aeblegrod-pa-aero` | `aeblegroed-paa-aeroe` |
| French | L’été à Paris | `lete-a-paris` | `l-ete-a-paris` |
| Greek | Αθήνα | `a8hna` | `athina` |
| Ukrainian | Київ | `kiyiv` | `kyiv` |

## This is a public alpha

Try it on a sandbox environment or a test project first. The spelling rules and settings may still change between versions. An update never changes the slugs you already have, but new ones may be spelled differently.

We'd especially like to hear from native speakers: if a slug looks wrong in your language, tell us in the [community forum](https://community.datocms.com/t/slug-field-locale-aware-transliteration-a-ae-o-oe-u-ue-ss-ss/8716/) with the title, the language and the slug you expected.

## Installation

1. Install the plugin. It needs no permissions.
2. Open a slug field, go to **Presentation**, and change **Field editor** to **Locale-aware slug**. If the field used the built-in editor, its URL prefix and placeholder are kept.
3. In the **Validations** tab, check that **Reference field** is on: the slug is made from that field.

Repeat steps 2 and 3 for each slug field that should use it.

## Writing slugs

While a record or block is new, its slug follows the title. After that, it changes only when an editor types a new one or clicks the regenerate button. Slugs typed by hand are never replaced on their own.

A localized slug uses the rules of its locale, and a regional locale such as `de-CH` uses those of its language. A slug that isn't localized uses the project's primary locale.

| Title | What happens |
| --- | --- |
| Latin alphabet | Accents are removed, unless the language expects something else, such as `ü` → `ue` in German |
| Cyrillic, Greek, Georgian, Armenian | Converted to Latin letters |
| Other scripts, such as Arabic, Chinese, Hebrew, Hindi, Japanese, Korean and Thai | No automatic slug, because a good one needs more than letter rules. Editors type their own, unless the field keeps the original script |

Punctuation and spaces become hyphens. `1.000` becomes `1000`, but `1 000` becomes `1-000`.

There is often no single right spelling. The rules follow what news sites in each language do in their URLs, or the official system where those sites disagree.

## Keep the original script

This is a setting of each field, in **Presentation**. It makes `東京-2026` from “東京 2026”, and `привет-мир` instead of `privet-mir`. Languages in the Latin alphabet don't change.

![The Presentation tab of a slug field, with a URL prefix, a placeholder and Keep the original script turned on](docs/field-settings.png)

By default, a slug field only accepts `a-z`, `0-9`, `-` and `_`. To turn this setting on, first go to **Validations** and turn off **Match a specific pattern**, or use a custom pattern such as:

```
\A[\p{L}\p{M}\p{N}-]+\z
```

These slugs are often percent-encoded in URLs, so your website may have to decode the slug before it looks up the record.

## Custom replacements

Set your own spelling for names and terms in the plugin settings. They apply to every field that uses the plugin and override the built-in language rules.

![The plugin settings with four replacements: Müller to muller in German, the euro sign to euro in German, Swedish and Greek, the euro sign to euros in French, and Wi-Fi to wifi in all languages](docs/custom-replacements.png)

With these, “Müllers Café” becomes `mullers-cafe` in German instead of `muellers-cafe`, and “10 €” becomes `10-euro` instead of `10`.

## Good to know

- **API and imports:** records created through the API don't go through the plugin.
- **Length:** slugs are cut to 80 characters, or 40 if they keep a non-Latin script, between words where possible.
- **Browsers:** the local “and” comes from the browser. Where it doesn't know the language, `&` is dropped.
- **Version history:** past versions of a record show `https://example.com/` instead of your URL prefix. The slug itself is right.

## Development

```bash
npm install
npm run dev
npm run lint && npm run test && npm run build
```

`src/slugify` is the slug engine. It doesn't depend on DatoCMS, React or the DOM, and its language rules are in `rules.ts`.

`benchmark` compares it with other libraries on pairs of real titles and URLs. It has its own `package.json`, so those libraries never reach the plugin.
