# Bynder

Lets editors pick assets from your [Bynder](https://www.bynder.com/) portal in a DatoCMS field. The field saves a copy of what a website needs to show each asset, and tells editors when Bynder changes, archives or deletes one.

![The Select assets from Bynder picker over a record: a grid of product photos from the portal with search, filters and collections, three of them selected and Add assets in the footer](docs/picker.png)

- **Bynder's own picker**: search, filters and collections over the whole portal, for one asset or several.
- **Nobody signs in to Bynder**: the picker uses the token saved in the plugin settings.
- **Fields for what you need**: any asset, or only images, videos, documents or audio; one asset or an ordered list.
- **Everything a frontend needs**: URLs, sizes, description, tags, focus point and metaproperties are in the record, so the website needs no call to Bynder.
- **In step with the DAM**: each asset that Bynder changed, archived, deleted, limited or watermarked gets a status, and one click copies Bynder's changes.
- **A check before publishing**: stops, or asks about, records with archived or deleted assets.

## Connect your portal

Install **Bynder** from **Configuration → Plugins**, then fill in the plugin settings:

1. **Bynder portal**: the address you open Bynder at, such as `https://example.bynder.com`.
2. **API token**: a permanent token of your portal (see below).
3. **When a record with archived or deleted assets is published**: ask the editor to confirm, stop the publication, or don't check.

**Save** tests the address and the token against Bynder first, and saves only when they work.

![The plugin settings: the Bynder portal address, the hidden API token, and the three choices for records published with archived or deleted assets, with Ask the editor to confirm selected](docs/plugin-settings.png)

A Bynder administrator creates the token in the portal, under **Settings → Advanced settings → Portal settings → Permanent tokens → Add new token**. Give it the scopes `asset:read`, `collection:read`, `meta.assetbank:read` and `transformations:read`, and assign it to a user who can see the assets that editors should pick. Bynder shows the token once. If the **Permanent tokens** entry is missing, ask Bynder's support to enable permanent tokens for the portal.

Everyone who can open the plugin settings can read the token, and each editor's browser sends it to Bynder. Give it read access only.

## Add a Bynder field

Add a **JSON** field and choose **Bynder** as the field editor in its **Presentation** tab. Then choose what **Editors pick** (any asset, images, videos, documents or audio) and **How many** (one, or multiple). The field also works inside blocks.

![The Presentation tab of a JSON field with Bynder as its field editor, set to Any asset and Multiple](docs/field-settings.png)

## Pick assets

In the record, click the empty field, or **Add assets** on a field that already has some. The picker is Bynder's Compact View: it shows what the user of the token can see, limited to the asset types of the field. The assets already in the field are selected when it opens, and **Add assets** saves the selection.

Each asset shows its picture, name, type, dimensions and file size. Drag assets to reorder them, or use the **⋮** menu to **Replace** an asset, **Open in Bynder**, move it or **Remove** it.

![A record with a Cover image field and a Gallery field: one gallery asset is marked Changed in Bynder and another Archived, the menu of the first offers Update from Bynder, Replace, Open in Bynder, Move down and Remove, and Update 1 asset from Bynder sits under the list](docs/record.png)

## Stay in step with Bynder

Every time a record opens, the plugin compares its assets with Bynder and marks the ones that need attention:

| Status | What it means |
| - | - |
| Changed in Bynder | Bynder has a newer name, description, file or metadata. **Update from Bynder** copies it into the record. |
| Archived | The asset is archived. A website may no longer be able to show it. |
| Deleted in Bynder | Bynder no longer has the asset. Replace or remove it. |
| Limited use | Bynder marks the asset as limited use: check its usage rights. |
| Watermarked | Bynder serves the asset with a watermark. |

Before a record is published, the plugin asks Bynder whether each of its assets (the ones in blocks too) still exists and isn't archived. If one doesn't, the editor confirms or the publication stops, as chosen in the settings.

![The confirmation before publishing: Publish with an unavailable asset? An asset is archived in Bynder, with Cancel and Publish anyway](docs/publish-check.png)

## Use the assets in your frontend

Query the field by its API key. The Content Delivery API returns the document below, or `null` for an empty field. A field for one asset has one item in `assets`.

```json
{
  "version": 1,
  "assets": [
    {
      "id": "38CA27B5-4658-4BCA-83CD013DD739B2D5",
      "name": "AuraFlask Coral – Beach sunset",
      "type": "image",
      "description": "Coral AuraFlask in the sand at sunset.",
      "copyright": "AuraFlask",
      "tags": ["beach", "coral"],
      "extension": "png",
      "width": 1376,
      "height": 768,
      "fileSize": 1987654,
      "derivatives": {
        "mini": "https://example.bynder.com/…/mini-AuraFlask-Coral",
        "thul": "https://example.bynder.com/…/thul-AuraFlask-Coral",
        "webimage": "https://example.bynder.com/…/webimage-AuraFlask-Coral"
      },
      "originalUrl": "https://example.bynder.com/…/AuraFlask-Coral.png",
      "videoPreviewUrls": [],
      "transformBaseUrl": null,
      "focusPoint": { "x": 0.5, "y": 0.25 },
      "metaproperties": { "Markets": ["Global", "EMEA"] },
      "dateModified": "2026-12-18T14:26:35Z"
    }
  ]
}
```

- `type` is `image`, `video`, `document` or `audio`.
- `derivatives` holds the URLs of your portal's derivatives by name, custom ones included.
- `originalUrl` is `null` when the asset isn't public and the token's user can't download it.
- `transformBaseUrl` is the base for Bynder's Dynamic Asset Transformations (add your own parameters, such as `?io=transform:fill,width:800,height:600`), or `null` on a portal without them.
- `focusPoint` is given as fractions of the width and the height from the top left, or `null`.
- `width`, `height`, `fileSize` and `extension` are `null` when Bynder doesn't know them.
- `videoPreviewUrls` lists the preview files Bynder made for a video. It is empty for the other types.
- `metaproperties` holds the asset's metaproperties by their name in Bynder, each with the options chosen for it. A metaproperty without a value is left out.
- `dateModified` is when Bynder last changed the asset.

## Good to know

- **Records change only when an editor updates them:** a change in Bynder shows as a status the next time the record opens, and never changes published content by itself.
- **The publishing check covers the DatoCMS interface:** not scheduled publications or publications through the API. If Bynder can't be reached, the record is published and the editor sees a warning.
- **An asset is missing from the picker:** the token's user can't see it in Bynder, or it is archived.
- **The picker opens without filters or collections:** the token lacks one of the scopes above.
- **The picker's language:** it follows the DatoCMS interface in English, Dutch, German, French and Spanish, and is in English otherwise.
- **Bynder doesn't learn where DatoCMS uses an asset.**

## Development

```bash
npm install
npm run dev      # the plugin, to install as a private plugin
npm run harness  # every surface and state, without a DatoCMS project
npm run test
npm run lint
npm run build
```
