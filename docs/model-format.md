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

## Canonical schematics

### Graphics

KiCad schematic drawing families project directly to shared CircuitJSON:

- rectangles and circles retain center, size/radius, stroke, fill, dash, and
  component ownership;
- since 1.3.73 a rectangle with round corners states them as `corner_radius`, the
  name that CircuitJSON has for rectangles of a board. The exporter writes a
  closed line instead, because KiCad reads such a radius only since version 10;
- unequal ellipses use 48 deterministic path points, while cubic Beziers use
  24 segments, on sheets, in placed symbols, and in symbol library previews;
- rectangles, circles, and paths state `is_filled` as `true` or `false`, also
  when the KiCad file names no fill. The area of a filled polyline or Bezier
  ends at the straight line through its ends. Its outline is closed only where
  the last point repeats the first, and the way back to KiCad keeps it so. In
  the rows of other software the outline of an area is always closed. A shape with a hatch of KiCad 10
  is not filled, because a hatch consists of lines. A fill for which no color
  was chosen states the color of the layer as `fill_color`;
- arcs retain canonical center/radius/angle/direction geometry. The rows of a
  sheet do not state the fill of an arc;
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
  Without such a property it has no `manufacturer_part_number`. Its library id is
  the `library_reference`. The `ftype` comes from reference, library id, footprint, and value alone;
- power symbols keep their graphics and name their net through a
  `schematic_net_label`. They are no components, so they add no
  `source_component`, no `schematic_component`, and no ports. Their graphics
  name that label as `schematic_net_label_id`.

### Direction and unit

CircuitJSON does not state in which direction `y` counts on a schematic, nor
that all documents agree on it:

- The rows of this toolkit count `y` down, on sheets and in the previews of
  symbol libraries, and the shared renderer draws them that way. So do the rows
  of `altium-toolkit`. A text or an arc turns clockwise there.
- Documents of tscircuit count `y` up. The CircuitJSON source describes the
  vector of a port as [`+X right, +Y up`](https://github.com/tscircuit/circuit-json/blob/main/src/schematic/schematic_port.ts),
  [circuit-to-svg](https://github.com/tscircuit/circuit-to-svg/blob/main/lib/sch/convert-circuit-json-to-schematic-svg.ts)
  puts the largest `y` at the top, and
  [circuit-json-to-kicad](https://github.com/tscircuit/circuit-json-to-kicad/blob/main/lib/schematic/CircuitJsonToKicadSchConverter.ts)
  turns `y` over on the way to KiCad.

The KiCad exporter tells the two apart and turns only sheets over that count up:

1. The `software_used_string` of a document names what wrote it. `kicad` and
   `Altium Designer`, the names that the toolkits state, count down, and
   tscircuit counts up.
2. The rows of other software tell it themselves, because all name the sides of
   a symbol the way a reader sees them. A pin at the top or bottom is compared
   with the middle of its symbol, a net label with the point it is attached at
   (`anchor_position`, `anchor_side`), and the first row of a table with the
   last one. Every symbol, label, and table has one vote. Pins that state no
   length do not count.
3. A document without any of this counts down.

Boards go by the name of the software alone, because nothing in their rows
tells the direction. What the exporters read, seen from the top of the board:

| Written by                      | `y`  | Angles                                                                    |
| ------------------------------- | ---- | ------------------------------------------------------------------------- |
| `kicad`                         | down | counter-clockwise; pads of bottom parts and texts on the bottom clockwise |
| `Altium Designer`               | down | clockwise                                                                 |
| tscircuit, other software, none | up   | counter-clockwise                                                         |

Older rows of `Altium Designer` name the top for every surface pad. When no pad
of such a document is on the bottom, the pads of a bottom part follow their part. A host that builds rows of its own must not name
`kicad` or `Altium Designer` for them unless it keeps the frame of these files.

### Parts of a board

- The `source_component` of a footprint names the footprint in `footprint` and
  `library_reference`. It has a `manufacturer_part_number` only if a field of the
  footprint states one, such as `MPN`, `Manufacturer Part Number`, or `MFR_PN`.
- Every footprint is a `pcb_component` with a `source_component` of its own, also
  where a board repeats a reference, for example for logos, mounting holes, and
  placeholders such as `REF**`. Their `name` stays the reference as written.
- The first footprint with a reference has the plain ids of it, for example
  `…_pcb_component_ref`. Every further one adds its KiCad `uuid` (`tstamp` in
  older files), and a number where the file has none or repeats it. Ids of
  references that occur once never change. Among repeated ones, the plain id
  belongs to the one that the file lists first.

### Keepouts and zones of a board

- A rule area that forbids something on a copper layer is a `pcb_keepout`.
  `keepout_targets` tells what it forbids: `tracks`, `vias`, `pads`,
  `copperpour`, and `footprints`. Most rule areas forbid only some of them, so a
  reader that treats every keepout as closed is stricter than KiCad.
- CircuitJSON has keepouts as rectangles and circles only. Any other outline
  states the box around it as `rect`, and the outline as `points` with
  `legacy_shape: 'polygon'`, which the shared renderer draws.
- `layers` lists the copper layers, `source_layers` all KiCad layers where some
  have no copper. `name` is the name of the area. The keepout of a footprint
  names it as `pcb_component_id` and comes back inside of it.
- Rule areas that allow everything and those without a copper layer have no row.
- A `pcb_copper_pour` is copper that exists, so a zone has one for each of its
  filled areas and none without a fill. CircuitJSON has no row for a zone that is
  yet to be filled, and one with its outline would show copper that the board
  does not have. The native model lists the outlines of all zones as
  `pcb.zoneSemantics`.
- A filled zone beside the copper, such as one on the silkscreen or the solder mask,
  has the row of a polygon drawn on that layer, with `source_type: 'zone'`. The
  exporter writes it back as a polygon.
- Lines, arcs, circles, rectangles, polygons, and curves that a footprint draws
  on copper are copper of its part, and each row names it as `pcb_component_id`.
  A line is a `pcb_trace`, which states an arc or a circle as `shape` beside its
  `route`. A filled shape is a `pcb_copper_pour`. If KiCad draws a line around
  it, a polygon has a further `pcb_trace` for that line, and the area of a circle
  includes it; a round pour states its `center` and `radius`. Since 1.3.69 such a
  trace names its area as `pcb_copper_pour_id`, because both are one shape. These
  rows have no net, as in KiCad, and the exporter writes them back as drawings of
  the footprint.
- Shapes that the board itself draws on copper have the same rows without
  `pcb_component_id`. `source_type` names the kind of the shape, such as
  `gr_line` or `gr_poly`. If KiCad states a net, a pour names it as
  `source_net_id` and a trace through its `source_trace`. The exporter writes
  them back as drawings of the board, not as tracks or zones.
- The straight pieces of arcs and circles on copper stay within 0.01 mm of the
  curve, and those of rectangles with round corners within 0.005 mm on all layers.
- A dashed or dotted shape on copper has one `pcb_trace` for every dash and dot, as
  KiCad draws it. Such a shape is never filled.
- Dimensions, targets, and barcodes on copper are copper too. Their lines are
  `pcb_trace` rows, and the bars of a barcode are `pcb_copper_pour` rows. A pour with
  holes has the shape `brep` with a `brep_shape`; its `points` are the outline. The
  text of a dimension is a text row. Images have no rows, as KiCad does not make them.
- The text of a dimension has the angle that KiCad draws. In a footprint it is kept
  readable, so it never stands on its head, unless the file unlocks it. On a board this holds
  only for texts that follow their dimension.
- A shape on several layers, such as copper without solder mask, has rows for
  each of them. Its copper states `is_covered_with_solder_mask: false`, a pour also
  `covered_with_solder_mask: false`, and `solder_mask_margin` if the opening is wider.
  The row of the mask layer has `is_mask_opening`, and the exporter writes both back as
  one shape on both layers.
- Dashes, dimensions, targets, and barcodes on layers without copper are split in the same
  way. Each piece is a `pcb_silkscreen_path`, `pcb_fabrication_note_path`, or `pcb_note_path`
  with an id of its own. A path has no holes, so a bar with holes is one outline with slits
  that have no width. A courtyard is never split.
- The exporter writes a `pcb_copper_text` as a text on the copper layer that its
  `source_layer` or `layer` names, also on inner layers. A text with
  `pcb_component_id` belongs to the footprint, any other to the board.
- `is_knockout` marks a text whose letters are holes in a filled frame. The
  rows of a KiCad board state it, and the exporter keeps it for every text.
- `is_unlocked` marks a text of a part that KiCad does not keep readable from below or
  from the right when the part is turned. The rows of a KiCad board state it for texts,
  fields, and the texts of dimensions. The exporter writes the mark back, and also for a
  text that stands upside down without it.
- `source_font_face` names the font of a KiCad text, such as `Arial`. A text without it
  takes the stroke font of KiCad. The two stand at different heights: the feet of outline
  letters lie on the base line, those of the stroke font 1/21 of the size below it.
- `letter_outlines` holds the letters of a text in an outline font on `F.Mask` or `B.Mask`,
  where their exact area opens the solder mask. KiCad stores these letters beside the text,
  so the font need not be there. Each entry is one shape: an outer ring and its holes, with
  points in millimeters on the board, also for the texts of footprints.
- `is_bold`, `is_italic`, and `line_spacing` state the rest of the font of a KiCad text or
  field. They stand only on rows whose font differs from the usual one, and the exporter
  writes them back together with `source_font_face`. Rows of type `schematic_text` have the
  first two and `source_font_face` as well, and `font_width` where their letters are not
  as wide as high.
- `source_text_kind` of a `schematic_text` names the field of a symbol that it shows, such
  as `Reference` or `Value`. The exporter needs it to tell two fields with the same words
  apart. Texts that show no field do not state it.
- `is_stroke_width_derived` marks a text whose file states no pen. Its `stroke_width` is the
  pen that KiCad derives: an eighth of the width of the letters, a fifth for bold ones, and at
  most a quarter of their smaller side. The exporter leaves such a pen to KiCad, which places
  the text a little further to the side when the file states it. A `schematic_text` has a
  `stroke_width` only if its pen differs from the usual one of KiCad.

### Pads of a board

- A pad without a number has no `pcb_port`, no `source_port`, and empty
  `port_hints`. The exporter writes no number for it either. A row
  without `port_hints` takes the number or the names of its `source_port`.
- The exporter makes up no number for a pad whose rows name no pin, because it
  could be that of another pad. KiCad allows pads without a number, and they keep
  their net. An empty list `port_hints` on a pad or its `source_port` says that
  there is no number.
- Only where a pad names a `source_port` that says nothing about its number, the
  pad and the pin of the symbol share one: the number that the pad or the
  `schematic_port` states, or else one that is free in the part.
- A pad without copper that opens the paste mask is a `pcb_solder_paste` and no
  pad. One with a free outline states the box around it as `rect` and the
  outline as `points`. Pads that open only the solder mask have no row.
- `x` and `y` of a `pcb_plated_hole` are the place of the copper, and
  `hole_offset_x` and `hole_offset_y` lead from there to the hole. The port
  stands at the hole, which is the place of the pad in KiCad.
- The outline of a KiCad pad with a form of its own surrounds its anchor and all
  of its shapes with the width of their lines. An outline has no holes, so free
  areas inside and pieces apart from each other are joined with it by slits and
  bridges that have no width. Marks for spokes and for the number are no copper.
- `source_layers` lists the KiCad layers of a pad that differ from the usual
  ones, for example of a pad without paste.
- CircuitJSON names eight inner copper layers, KiCad has thirty. Everything deeper
  than `In8.Cu` is on `inner8` too, so copper from the inside never appears on the
  outside. Rows and points of a route on these layers state the exact one as
  `source_layer`. Those on several layers, such as vias, ports, and keepouts, list
  all of them as `source_layers`. The exporter reads both. A via of KiCad names the
  two layers at its ends, so the exporter takes the outer ones of a longer list.
- `source_net_id` names the net of a pad or via, even when no track leads to
  it. Pads and vias without an assigned net omit this field.

Coordinates of a KiCad sheet or symbol are millimeters. Other sources may count
in another unit, for example `altium-toolkit` in steps of 10 mil. The option
`schematicScaleFactor` of the exporter states the millimeters of one step, which
is 0.254 there.

### Pins

- On a sheet a `schematic_port` stands where the pin meets the body. `pin_length`
  leads from there in the `facing_direction` to the point where KiCad connects
  wires. A hidden pin and a pin without length draw no line and state no
  `pin_length`. Their port stands at the connection itself.
- In a preview of a symbol library a `schematic_port` stands at the connection,
  as tscircuit writes it. `distance_from_component_edge` is the length of the
  pin, and `side_of_component` names its side.
- `display_pin_label` is the text that KiCad shows at the pin: its name, its
  number where the name is hidden or missing, or an empty text.
- The number of a pin is the `pin_number` of its `source_port`. CircuitJSON has
  numeric ones only, so a number that they do not give back, such as `A3`, `01`, or
  `+1`, is the first of the `port_hints`.
  A pin without a number states neither.
- `do_not_connect: true` on a `source_port` stands for the cross at an open pin.

### Settings and fields of symbols

`metadata.kicad_symbol` holds what a symbol states beside its drawing, on the
`schematic_component` of a placed symbol and on the `schematic_symbol` of a
library symbol. `properties` maps the name of a field to its `value` and to
`effects.hide` where the field is not shown or hidden as usual: reference and
value are shown, all others are hidden. Private and empty fields are left out.
A field that no text shows, because it is hidden or empty, states its place as
`at` and its look as `effects.font` and `effects.justify`, as far as KiCad does
not presume them. `at` counts from the origin of the symbol in millimeters, with
`y` upwards. On a placed symbol, place and alignment are those that the turned or
mirrored symbol shows on the sheet. `size` names the height of the letters as `x`
and their width as `y`, in the order of KiCad files.
`pinNames`, `pinNumbers`, `excludeFromSim`, `inBom`, `onBoard`, and `dnp` are
stated where they differ from what KiCad presumes. The visible fields are drawn
as `schematic_text` rows. Every unit of a part states its own fields and settings,
and the exporter writes them back to that unit only. A unit without any stated
field gets those of its part. `libraryReference` names the library symbol of a placed
symbol. The `library_reference` of the `source_component` is that of the first symbol
with the reference, and others can show another one. `unit` holds the number of the unit that a placed
symbol shows, counted from one, if its library symbol has several units, and
`unitCount` tells how many it has. The exporter keeps the numbers. A symbol with
one unit is a part of its own, also if others have the same reference, and so
are symbols that differ in their `unitCount`. Rows without `unitCount` show less:
where some symbols with a reference state a number, one whose `kicad_symbol` has none
is no unit of their part. If no symbol states a number, the exporter reads the letters
behind the reference, or else counts the units in the order of the document.

The exporter names a library symbol after the `symbolName` that
`metadata.kicad_symbol` states. On the `source_component` it counts for all symbols
of the part, on a `schematic_component` only for that placed symbol. Without it, the
symbol is named after its `schematic_symbol` or the reference. Symbols with the same
name share one entry if they look alike, and others get a number behind the name.
Where several symbols with a reference show the same unit, those with the same name
belong together. Units that complete each other stay one part with the name of the
first one in the document. Characters that KiCad refuses in names become `_`.

A project can show one sheet several times. The sheet holds each symbol once, and
its designator is the reference of the first use. In the native model, a component
of such a sheet lists all of them as `uses`, each with the name of its `project`,
the `path` of the sheet, the `reference`, and the `unit`. Sheets that are shown once,
and files older than KiCad 7, state no `uses`.

In the native model, `schematic.sheet.id` is the identifier of the sheet, and
`schematic.sheet.uses` lists every place where a project shows the sheet, each with the
name of its `project` and the `path`. A path names the `id` of the root sheet and then
the `ownerIndex` of the sheet symbols down to the sheet. So an application can tell
whether these still lead there. KiCad leaves a sheet file in the folder when its
symbol is deleted, with the paths and references that it had. Files older than KiCad
7 list no places, and those without an identifier have an empty `id`.

The components of a board state in the native model as `symbolPath` which symbol they
were placed for: the `ownerIndex` of the sheet symbols from the root sheet on, then that
of the symbol. For a part with several units, KiCad names one of them. The path does not
name the root sheet itself. Footprints that were placed without a symbol state none.

`center` is the origin of a placed symbol. A preview states the middle of its
drawing as `center` and the origin of the symbol as `origin`.

### Nets, wires, and labels

- A `schematic_trace` holds the wires of a net. A `schematic_line` beside it
  only draws something.
- Nets whose names differ only in case or punctuation have ids of their own.
- A `schematic_net_label` states its kind as `label_type` (`local`, `global`, or
  `hierarchical`), the `label_shape` of a global or hierarchical one, and as
  `facing_direction` where its text extends. The `anchor_side` of these rows is
  always `top` and has no meaning.

### Images

Embedded schematic images emit a `schematic_image` row with `asset_id`,
`center`, `size`, `rotation`, source metadata, aspect-ratio policy,
render order, and opacity. The corresponding document asset has
`kind: 'schematic-image'` and the detected image media type. Default metadata
mode retains its exact `byteLength` with `data: null`; full mode returns the
exact decoded bytes. Image base64 is never stored inline in CircuitJSON.

## Native model and projects

The default `extensions: 'canonical'` retains compact KiCad kind and summary
metadata. Select `extensions: 'full'`, `preserveRaw: true`, or
`extensions: ['kicad.native-model']` to retain the renderer-compatibility model
under `document.extensions.kicad.native` without reparsing. With
`extensions: ['kicad.view-model']` the same place holds this model without its
reports and without the edges of filled areas in `pcb.polygons`. The names of
these parts stand in `$meta.omitted`.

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
- `model_unit_to_mm_scale_factor` states the millimeters of one unit in the
  model file: 2.54 for VRML files, which KiCad counts in tenths of an inch, 1000
  for GLB and GLTF files, which count in meters, and 1 for all others. It comes on top of `model_scale`.
- `model_asset.project_relative_path`, `model_asset.url`, and the matching
  `model_*_url` field contain the exact canonical project asset path.

Every board of a KiCad file has a `pcb_board` row of its own since 1.3.76, with
its own center, size, and outline. A `pcb_cutout` names its board in
`pcb_board_id`, and a cutout that crosses several boards has one row for each.

The stackup sets `pcb_board.solder_mask_color` and the canonical 3D scene's
`board.solderMaskColor` as `#RRGGBB`. The two sides share one color. A recognized
`F.Mask` color takes precedence over `B.Mask`. When neither layer specifies a
recognized color, the board row omits the field and the viewer keeps its default.
Named colors follow the [KiCad 3D mask palette](https://docs.kicad.org/doxygen/board__adapter_8cpp_source.html#l00180)
with charcoal for translucent black on an opaque surface. Custom RGB and
RGBA colors keep their RGB channels. The native extension preserves the
original per-layer values in `pcb.kicadBoard.setup.stackup.layers`. Its legacy
scene format stays unchanged.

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
