# Preview harness

A dev-only page that renders the plugin's real entrypoints outside DatoCMS,
with a mock `ctx` and a Bynder portal in memory (`mockBynder.ts`), in light
and dark mode, inside an iframe sized like the dashboard's. It is never part
of the production build.

```bash
npm run harness          # http://localhost:5179/
```

`index.html?surface=<id>&state=<name>&scheme=light|dark&width=<px>&bare=1`

| Surface | Hook |
| - | - |
| `config` | `renderConfigScreen` |
| `fieldConfig` | `renderManualFieldExtensionConfigScreen` |
| `field` | `renderFieldExtension` |
| `bynderPicker` | `renderModal` |

The picker's library is Bynder's Compact View, which only runs against a real
portal: the harness shows the picker's own messages, and a stand-in that
answers a selection from the mock library. Test the library itself in a
DatoCMS project.

The states of each surface are in `surfaces/*.tsx`. `datocms-tokens.css` is a
copy of the dashboard's color tokens for the default theme: update it when
the kit starts reading a token it doesn't have.
