<!--
SPDX-FileCopyrightText: 2026 André Fiedler
SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Model Format

The common parser returns an immutable document envelope:

```js
{
    schema: 'ecad-toolkit.document.v1',
    modelSchema: { name: 'circuit-json', version: '0.0.446' },
    model: [],
    source: {
        format: 'kicad',
        fileName: 'board.kicad_pcb',
        fileType: 'kicad_pcb'
    },
    extensions: { kicad: {} },
    assets: [],
    diagnostics: [],
    statistics: {}
}
```

`model` is a dense CircuitJSON array with no augmented array properties. It is
the only model consumed by the common renderer, interaction, query,
manufacturing, simulation, and 3D scene services. Existing KiCad parsers
already project source structures into CircuitJSON, so the convergence layer
passes that projection through the shared
`CircuitJsonDocument.normalizeModel()` copy-on-write normalizer before
validation and protection. This canonicalizes supported pre-union aliases such
as artwork `points`/`path` routes and KiCad layer names without an app adapter
and without changing the retained native extension model.

## Canonical schematic graphics

KiCad schematic drawing families project directly to shared CircuitJSON:

- rectangles and circles retain center, size/radius, stroke, fill, dash, and
  component ownership;
- unequal ellipses use 48 deterministic path points, while cubic Beziers use
  24 segments, on sheets, in placed symbols, and in symbol library previews;
- rectangles, circles, and paths state `is_filled` as `true` or `false`, also
  when the KiCad file names no fill. The area of a filled polyline or Bezier
  ends at the straight line through its ends. A shape with a hatch of KiCad 10
  is not filled, because a hatch consists of lines. A fill for which no color
  was chosen states the color of the layer as `fill_color`;
- arcs retain canonical center/radius/angle/direction geometry;
- previews of symbol libraries have the direction of sheets, with `y` pointing
  down. A polyline, an arc, or a Bezier with a fill gives two kinds of rows
  there: a `schematic_path` with `stroke_width: 0` for the area and rows for
  the open line. Areas in line color follow the other areas, as KiCad paints
  them;
- every unit of a library symbol is a `schematic_component` of its own in these
  previews, with the letter of the unit behind its reference. The units share
  the `source_component` and the `schematic_symbol`, and only the first body
  style is drawn. Marks of pins are a `schematic_circle` or an open
  `schematic_path` behind the areas of the body;
- a text inside of a symbol is a `schematic_text` of its component and names its
  `anchor`. It reads to the right or upwards, and since rows turn clockwise an
  upward text has a `rotation` of 270. A preview gives one row for every line
  of a text;
- polygons, rule areas, text boxes, tables, and standalone text retain their
  representable geometry and style. The path of a rule area ends at its first
  point, and it is red where the file names no color;
- hierarchical child boxes use `schematic_sheet_symbol`, retain their name,
  `source_file_name`, and the width of their outline as `stroke_width`, and
  own their ports through `schematic_sheet_symbol_id`. They are not emitted
  as selectable `schematic_sheet` pages;
- every placed symbol, also every unit of a part in several units, is a
  `schematic_component` of its own and owns the graphics that it draws. The
  units of one part share one `source_component`. A `schematic_port` names the
  unit that draws its pin and stands at the body; a drawn pin states its
  `pin_length`, the length of its line in its `facing_direction`;
- the `source_component` of a placed symbol takes its
  `manufacturer_part_number` and supplier part numbers from the properties of
  the symbol. Of several units the lowest one that fills a property decides.
  Without such a property `manufacturer_part_number` is the library id. The
  `ftype` comes from reference, library id, footprint, and value alone;
- power symbols keep their graphics and name their net through a
  `schematic_net_label`. They are no components, so they add no
  `source_component`, no `schematic_component`, and no ports.

Embedded schematic images emit a `schematic_image` row with `asset_id`,
`center`, `size`, `rotation`, source metadata, aspect-ratio policy,
render order, and opacity. The corresponding document asset has
`kind: 'schematic-image'` and the detected image media type. Default metadata
mode retains its exact `byteLength` with `data: null`; full mode returns the
exact decoded bytes. Image base64 is never stored inline in CircuitJSON.

The default `extensions: 'canonical'` retains compact KiCad kind and summary
metadata. Select `extensions: 'full'`, `preserveRaw: true`, or
`extensions: ['kicad.native-model']` to retain the renderer-compatibility model
under `document.extensions.kicad.native` without reparsing.

Consumers should resolve that optional model through
`KicadExtensionResolver.nativeModel(document)` from
`kicad-toolkit/extensions`. The resolver validates the canonical schema and
owned KiCad source marker before returning the native record; absent or
wrong-format extensions return `null`. This keeps canonical `model` as the
shared data path while allowing native 2D fidelity where a host explicitly
requests it.

`ProjectLoader` returns `ecad-toolkit.project.v1` with canonical documents,
project relationships, namespaced KiCad metadata, assets, diagnostics, and
statistics. ZIP paths and central/local metadata are validated before
inflation; extracted sizes and CRC32 values are then verified. With
`extensions: 'none'` or an empty extension selection, the exact project
extension map is `{}`.

## PCB 3D model placement

Each visible KiCad footprint `(model ...)` node is represented by a separate
CircuitJSON `cad_component`, including when one footprint has multiple visible
models. Every row links to the same `pcb_component_id` and
`source_component_id` as its footprint and has a stable per-model
`cad_component_id`.

Board and model-local transforms remain independent:

- `position` and `rotation` contain the footprint's board placement.
  `position.z` is the parsed board surface: half the board thickness for a top
  component and the negative half for a bottom component.
- `model_offset`, `model_rotation`, and `model_scale` contain the model node's
  local offset in millimeters, rotation in degrees, and axis scale.
- `model_asset.project_relative_path`, `model_asset.url`, and the matching
  `model_*_url` field contain the exact canonical project asset path.

The canonical `pcb_board.thickness` comes from KiCad's `(general (thickness
...))` value and defaults to 1.6 mm only when KiCad omits a positive thickness.
`${KIPRJMOD}` is resolved relative to the nearest owning `.kicad_pro`
directory, including the prefix introduced by a ZIP entry. The board directory
is used only when no owning project entry exists. Direct relative references
are resolved against the board directory, while already exact project asset
paths remain unchanged. When the resolved path is not a loaded
asset but the same relative path exists below an enclosing directory of the
resolution base (for example a board opened from a KiCad backup archive kept
inside its project), the nearest enclosing match is used and reported with the
informational `kicad.pcb.3d-model.resolved-from-enclosing-directory`
diagnostic. Unknown variables and unsafe or unmatched references
are retained verbatim and produce diagnostics instead of being guessed. Hidden
native model nodes do not create render placements and are retained through an
informational diagnostic (and through `kicad.native-model` when that extension
is selected).

With `decodeAssets: 'full'`, project-level companion assets retain their exact
bytes. `pcb-scene3d-viewer` consumes those canonical `ToolkitAsset` payloads
directly; no ECAD Forge path or payload adapter is required.

The complete augmented-array and renderer-model reference remains in
[Native Model Format](native-model-format.md). Machine-readable schemas remain
under [`docs/schemas/kicad_toolkit/`](schemas/kicad_toolkit/).

## Loaded net-name queries

The `LoadedDesignNetlistService` extension lists and searches declared names in
`schematic.nets` and `pcb.nets`, including named nets without component pins.
Names are trimmed, deduplicated, and sorted. Retained native document envelopes
use the same lookup. Missing net names still produce a missing-data error.

Net listing does not create schematic connectivity: `hasConnectivity`, component
pin queries, and extended-net traversal continue to use the schematic pin graph.
