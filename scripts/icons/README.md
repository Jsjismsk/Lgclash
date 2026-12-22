# Interface icon subsets

Lgclash uses the built-in Lucide controls and 15 optional drawing styles. Only the geometry used by this app is packaged. The preview grid reads eight small navigation samples per pack. Android imports a pack when it is selected. The macOS file-based WebView uses a single classic script, where the data is parsed on demand.

| Project | Subsets | Documentation | License |
| --- | --- | --- | --- |
| [Lucide](https://github.com/lucide-icons/lucide) | Default React icons | [React](https://lucide.dev/guide/packages/lucide-react) | ISC, MIT |
| [Tabler](https://github.com/tabler/tabler-icons) | Outline | [Icons](https://tabler.io/icons) | MIT |
| [Feather](https://github.com/feathericons/feather) | Feather | [Usage](https://feathericons.com/) | MIT |
| [Heroicons](https://github.com/tailwindlabs/heroicons) | Outline, mini solid | [Usage](https://heroicons.com/) | MIT |
| [Ionicons](https://github.com/ionic-team/ionicons) | Outline, filled, sharp | [Guide](https://ionic.io/ionicons/usage) | MIT |
| [Fluent UI System Icons](https://github.com/microsoft/fluentui-system-icons) | Regular, filled | [Guide](https://github.com/microsoft/fluentui-system-icons#usage) | MIT |
| [Google Material](https://github.com/google/material-design-icons) | Material Icons round and two tone, Material Symbols outline and sharp | [Icons](https://developers.google.com/fonts/docs/material_icons), [Symbols](https://developers.google.com/fonts/docs/material_symbols) | Apache 2.0 |
| [Material Design Icons](https://github.com/Templarian/MaterialDesign) | MDI | [Guide](https://pictogrammers.com/docs/library/mdi/) | Apache 2.0 |
| [Font Awesome](https://github.com/FortAwesome/Font-Awesome) | Free 6.7.2 solid | [Guide](https://docs.fontawesome.com/) | CC BY 4.0 |

## Updating a set

1. Add a semantic row in `semantics.txt` for each new control. Choose a concept in every family. Alternate style suffixes are supplied by `build.py`. The generator handles a few symbols whose official names differ across generations.
2. Run `python3 scripts/icons/build.py`. The pinned Iconify data archives and their extracted JSON are verified against `sources.json`. For offline rebuilds use `--cache DIR` with the previously verified JSON files. App builds use the checked-in subsets directly.
3. Run `node --test apple/web/tests/iconSets.test.mjs` and build both targets. Check the navigation shapes, focus labels and rapid switching on both platforms.
4. Include project notices in [THIRD_PARTY_NOTICES.txt](../../THIRD_PARTY_NOTICES.txt) and retain source provenance when changing a glyph.

The generator accepts a limited set of SVG geometry and presentation attributes. Shapes are converted to React elements with no runtime markup or network lookup. Timer and status symbols sometimes use a related shape from the same family. Brand marks and per-app or per-policy artwork keep their originals.
