# Media Layouts

Pick images together with the crop and the size your website shows them at. You set up a few named formats, like *Hero* or *Card*, and editors pick one for each image, right in the record. Your frontend gets everything it needs to render the image in one JSON value.

![A blog post with a Cover image field showing an office photo at the Hero crop, and a Photo gallery of three photos, each with its format on the right of its caption. The format menu of the portrait is open on Card, Square and Portrait, each with its crop and size](docs/record-formats.png)

- **Named formats**: each format is a name, a crop and an output width, set once in the plugin settings.
- **One image or several**: a field takes a single image or a gallery, and offers all the formats or only some.
- **See the crop**: each image shows at its crop, centred on its focal point.
- **Ready to render**: the field stores the URL, size, focal point, alt and title of each image, with its format, so no extra API call is needed.

## Installation

Install the plugin from the marketplace. It asks to act on behalf of the user: it uses that access to load the details of an asset that a stored value misses, such as its original size.

Then check the formats in the plugin settings and add the editor to a JSON field (below).

## Plugin settings: the formats

Open **Configuration → Plugins → Media Layouts**. The plugin starts with six formats: *Wide* (16:9, 1920 px), *Hero* (21:9, 1920 px), *Card* (4:3, 800 px), *Square* (1:1, 800 px), *Portrait* (3:4, 900 px) and *Original* (no crop, original size).

Each format has:

- **Name**: what editors pick, and what your frontend reads. Each format needs a name of its own.
- **Crop**: an aspect ratio, **Original** for no crop, or a custom ratio that you type, like `2.35:1`.
- **Width in px**: the output width. Leave it empty to keep the width of the image.

Click **Add format** to add one, and the trash of a row to remove it. Then click **Save**.

![The plugin settings: a Formats list with a name, a crop and a width in pixels for Wide, Hero, Card, Square, Portrait and Original](docs/plugin-settings.png)

## Set up a field

1. Go to **Schema**, open the model and add a **JSON** field, or click an existing one.
2. Open the **Presentation** tab and pick **Media layouts** as the **Field editor**.
3. Under **Images**, pick **One image** or **Several images**.
4. Under **Formats**, pick the formats that editors can use in this field, or leave it empty to offer all of them. New images get the first one.
5. Click **Save field**.

![The Presentation tab of the Photo gallery field with Media layouts as the field editor, Several images picked, and Card, Square and Portrait as its formats](docs/field-settings.png)

## Add images to a record

Click **Add image** (or **Add images** in a gallery) and pick from the media library. Each image shows at the crop of its format, with the name of the format on the right of its caption. Click the name to pick another format: the menu shows the crop and the final size of each one.

Point at an image to get **Edit metadata**, and **Replace** in a single-image field. Its **⋮** has **Remove**. **Edit metadata** changes the alt text, title and focal point stored in this field, not in the media library. New images take their alt text and title from the media library, in the language you're editing.

## Use the data on your website

The field returns JSON. A single image is one object, and a gallery is an array of them.

```json
{
  "uploadId": "abc123",
  "url": "https://www.datocms-assets.com/12345/team.jpg",
  "alt": "Three colleagues around a laptop",
  "title": null,
  "focalPoint": { "x": 0.5, "y": 0.3 },
  "formatName": "Hero",
  "aspectRatio": "21:9",
  "width": 1920,
  "height": 823,
  "originalWidth": 2500,
  "originalHeight": 1875
}
```

`formatName` is the name of the format, so your frontend can pick a component or a `sizes` attribute for it. `aspectRatio`, `width` and `height` are the crop and the size of the format when the editor picked it. Add imgix parameters to the URL to get the crop:

```js
const params = new URLSearchParams({ w: width, h: height, fit: 'crop' });
if (focalPoint) {
  params.set('crop', 'focalpoint');
  params.set('fp-x', focalPoint.x);
  params.set('fp-y', focalPoint.y);
}
const src = `${url}?${params}`;
```

Each image also has its `filename`, `format` (the file type, like `jpg`) and `size` in bytes. `width` is `"original"` when the format keeps the width of the image: use `originalWidth` then. `aspectRatio` is `"original"` for a format with no crop.

## Upgrading from 3.x

- **Formats replace the aspect ratio and width menus.** An installation from 3.x gets the six default formats. Images keep the crop and size they had: an image whose crop and width match a format shows its name, and any other shows its crop and size until an editor picks a format.
- **Width presets, default sizes, CSS classes and lazy loading are gone.** Stored values keep those keys, but the plugin no longer shows or changes them.
- **Layout mode is gone.** A field in Layout mode shows its images read-only, with a note. Its settings ask you to pick **One image** or **Several images**.

## Good to know

- **A changed format doesn't change images that already use it.** Each image stores the crop and size of its format when the editor picked it. Pick the format again to update an image.
- **A renamed format** no longer matches the images stored under its old name: they show their crop and size until an editor picks a format.
- **Gallery images stay in the order you add them.** To reorder, remove an image and add it again.
- **The media library doesn't count these images as used**, because they live inside a JSON value.
- **An asset that can't load** (for example, deleted) shows a warning with a **Remove** button.

## Development

```bash
npm install
npm run dev     # local dev server, to use with a private plugin pointed at it
npm run build
```

See the [DatoCMS plugin SDK docs](https://www.datocms.com/docs/plugin-sdk) to learn how plugins are built.
