# Block to Links

Turn a block into a model of its own. The plugin copies every instance of the block into a record of the new model and links those records where the blocks are, so content you used to copy from page to page becomes content you can reuse.

![The plugin settings with the Customer quote block picked: the analysis shows 5 affected records and 4 fields, and the list of fields that use the block, one inside another block and one localized](docs/analysis.png)

- **Analysis first**: see how many records and which fields use the block before anything changes.
- **Every place a block can live**: Modular content, Single block and Structured text fields, blocks nested inside other blocks, and localized fields.
- **Nothing is lost**: each block becomes a record with the same fields and values, in every locale. The original block is deleted only if you ask for it, and only after every block was compared with its record.
- **Stop at any time**: a conversion that stops halfway can be continued or undone.
- **Keep or replace**: add links next to the blocks and keep the original block, or replace the block for good.
- **Live content stays live, drafts stay drafts**: the conversion never publishes something that wasn't published.

> **This changes your schema.** Try the conversion in a sandbox environment first, check the result, and update your frontend queries before you run it on your primary environment.

## Installation

Install the plugin and allow it to **perform actions and API calls on behalf of the logged-in user**: it uses your access to read the schema, create the new model and update the records. Without that permission, the settings screen asks you to grant it. Your role must be able to edit the schema and the records involved. To replace a block, it needs full access to every record.

There is nothing to configure. The plugin works from its settings screen: **Configuration › Plugins › Block To Links**.

## Convert a block

1. In **Block to convert**, pick the block. The plugin scans the project and shows the **Analysis**: the number of records that contain the block and the fields that allow it.
2. Check **Fields using this block**. Each field shows its model, its type, and whether it sits **In a block** or is **Localized**. The arrow opens the field in the schema.
3. Choose the **Options** (see below). If some records can't be converted as they are, the plugin lists them with the reason and a link to each one.
4. Click **Convert to model**, or **Replace block** when you replace the block, and confirm. The button stays disabled, with the reason in its tooltip, while a replacement isn't possible: fix the records in the list, then click **Check again**.
5. Keep the page open while the conversion runs. When it ends, the summary shows the new model, the records created and the fields converted.

Click **Convert another block** to start over with a different block.

### Options

| Option | What it does |
|---|---|
| **Replace the original block** off (default) | The plugin creates a model called "*Block* (Converted)", adds a links field labelled "*Field* (Links)" after every Modular content and Single block field that uses the block, and adds an inline link after each block in Structured text. The blocks stay where they are, so you can check the result and delete the block yourself later. |
| **Replace the original block** on | The new model takes the block's name and API key, the links take the place of the blocks, and the original block model is deleted with its data, also from the older versions of the records. This can't be undone. Records that are published are published again with their links. |
| **Publish the records after the conversion** | For when you keep the block. Publishes again the records that were already published, with their links. Drafts and records with other unpublished changes aren't published. When it's off, the published records are left with unpublished changes. |

## How your content stays safe

The conversion has three steps, and only the last one deletes something:

1. **Copy**: the plugin creates the model, a record for each block, and the links to those records. The blocks stay where they are.
2. **Check**: when you replace the block, the plugin reads all the content again and compares every block with its record. If someone edited a record in the meantime, it copies the block again.
3. **Replace**: only if everything matches, the original block is deleted.

If something goes wrong, or you close the page, open the plugin settings again. The screen shows the conversion that isn't finished:

- **Continue** goes on from where it stopped, without making duplicates.
- **Undo** removes the new model, its records and the links. The original blocks are still in their place. Once the plugin started to delete the original block, you can only finish the conversion.

To replace a block, these records need your attention first, and the plugin lists them:

- **Records with validation errors**: the API refuses to save them. If you keep the block, they're skipped.
- **Records with unpublished changes**: their live version can have blocks that the draft no longer has. Publish or discard the changes.

A block that can contain itself can't be converted.

## What changes in your content

![A case study after the conversion: its Featured quote field now links to the Priya Raman record, and its Structured text body shows the Sofia Marchetti record as an inline link where the quote block was](docs/case-study.png)

Every block becomes a record of the new model. Blocks aren't merged: the same quote used on two pages becomes two records. What happens to each field depends on its type:

- **Single block**: becomes a single link field to the new model.
- **Modular content**: becomes a links field. If the field also allows other blocks, those blocks stay, and the links go to a new "*Field* (Links)" field right after it. The links keep their order, but not their position among the other blocks.
- **Required fields**: when you replace a block in a Modular content or Single block field that also allows other blocks, the field can have no value left. The plugin removes its **Required** or minimum size validation, so your editors can still save the records, and tells you which fields changed.
- **Structured text**: each block becomes an inline link to its record, in the same spot of the text. When you keep the original block, the inline link is added after the block.
- **Blocks inside other blocks**: are converted too, inside the parent block.
- **Localized fields**: the fields of the new model are localized, and each block becomes one record that holds its values in every locale.

![A solution page after a conversion that replaced the block: the Quotes field of a Quote carousel block now links to two records, and a Sections (Links) field after the Sections field links to the quote that sat between other blocks](docs/converted-record.png)

## Update your frontend

Linked records are queried differently from blocks, so update your GraphQL queries after a conversion:

- **Modular content and Single block fields** now return linked records instead of blocks. If you kept the block, the links are in the new `*_links` fields, so add those to your queries. If you replaced it, the fields keep their API keys, but check the fragments and types your queries use.
- **Structured text**: the records come back in `links` instead of `blocks`, so query `links` and render `inlineItem` nodes in your Structured text renderer.

## Good to know

- **Keep the page open:** closing the settings screen stops the conversion. Open it again to continue or undo.
- **Drafts:** if a model that uses the block has drafts, the new model has them too. The new records go live together with the record that links to them.
- **API keys:** a kept conversion names the model `<block>s_conv` (for example `customer_quotes_conv`) and the links fields `<field>_links`. Rename them in the schema if you want.
- **Large projects:** the plugin saves every record that contains the block once, and creates one record per block, so a block used in thousands of records takes a while. The new records count towards the record limit of your plan.
- **While it runs:** if you replace the block, make sure nobody edits the records that contain it until the conversion ends. The plugin copies again what changes during the copy and the check, but a change saved while the original block is being deleted can be lost.
- **Until it ends, edit the blocks:** if you continue a conversion, the new records get the content of the blocks again.

## Development

```bash
npm install
npm run dev     # serves the plugin at http://localhost:5173
npm run test
npm run build
```
