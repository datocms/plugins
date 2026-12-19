# Bynder

Pick assets from your [Bynder](https://www.bynder.com/) portal in a DatoCMS record. The field stores what a website needs to show each asset, and tells editors when Bynder changed, archived or deleted one.

![The Bynder asset picker open over a record](docs/picker.png)

## Setup

In the plugin settings, enter the address of your Bynder portal and a permanent API token. Then choose what happens when a record with archived or deleted assets is published: ask the editor to confirm, stop the publication, or don't check.

![The plugin settings](docs/plugin-settings.png)

A Bynder administrator creates the token under **Settings → Advanced settings → Portal settings → Permanent tokens**, with the scopes `asset:read`, `collection:read`, `meta.assetbank:read` and `transformations:read`. Editors can pick the assets that the token's user can see. Anyone who can open the plugin settings can read the token, so keep it read-only.

Then add a **JSON** field to a model and choose **Bynder** as its editor in the **Presentation** tab. There you also choose which asset types editors can pick, and whether the field holds one asset or several.

## In the record

Click the field to pick assets. You can reorder, replace and remove them, or open one in Bynder.

When a record opens, the plugin compares its assets with Bynder. An asset that changed there gets an **Update from Bynder** action, and archived, deleted, limited-use and watermarked assets are marked. The record changes only when an editor updates it.

![A record with a gallery from Bynder: one asset changed in Bynder, another archived](docs/record.png)

Publishing a record from the DatoCMS interface checks its assets again, and asks or stops when one is archived or deleted. Scheduled publications and publications through the API aren't checked.

## Stored value

The field stores this JSON, or `null` when it is empty. A field for one asset has one item in `assets`.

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

`type` is `image`, `video`, `document` or `audio`. `originalUrl` is `null` when the asset isn't public. `transformBaseUrl` is the base URL for Dynamic Asset Transformations, on portals that have them. `focusPoint` is a fraction of the width and of the height, from the top left.

## Development

```bash
npm install
npm run dev
```

Install it as a private plugin that points to the local server.
