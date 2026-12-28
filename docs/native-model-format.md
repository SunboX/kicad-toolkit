<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Native Model Format

This document describes the augmented CircuitJSON arrays and renderer models
retained by the 1.0.29 native extension API.

The public parser returns one Circuit JSON element array per parsed native
KiCad document. Circuit JSON is the serialized model contract. The returned
array also carries non-serialized renderer-compatibility fields that preserve
the previous ECAD Forge parser model for renderers and migration code.

## Circuit JSON Fields

Every parser result is an array of elements with a `type` field. The adapter
emits Circuit JSON elements for source project metadata, source components,
ports, nets, schematic symbols, schematic lines, schematic text, PCB boards,
PCB components, PCB pads, PCB text, PCB traces, PCB vias, copper pours, and
board cutouts where those structures are available in the source document. PCB
artwork on silkscreen, fabrication, and courtyard layers is serialized as
dedicated path or courtyard elements when parsed graphic primitives are
available. PCB text maps silkscreen and fabrication layers to dedicated text
element types and preserves normalized layer, position, rotation, font size,
stroke width, and hidden-state metadata. Angles of texts on layers of the bottom
count as that side is seen, so with the clock from the top, and all others against
it. Neither depends on whether a text is mirrored. PCB route
elements are built from connected track, arc, and via primitives so contiguous
same-net copper is represented as a route instead of isolated segments.
Generated PCB `source_trace.connected_source_port_ids` include every source
port physically touched by a route point, including internal pads and branch
nodes; `pcb_trace.route` endpoint annotations remain limited to start and end
PCB port ids.
Source components use supported Circuit JSON `ftype` values inferred from
reference prefixes, footprints, values, properties, and attributes. Preserved
metadata includes manufacturer part numbers and normalized
`supplier_part_numbers` when supplier-like part-number properties are present.
Numeric pad labels are emitted as source port names such as `pin1` while the
raw label is kept in `port_hints` and `pin_number` remains numeric.
Source net labels are canonicalized for Circuit JSON `source_net.name` values,
with punctuation-heavy or digit-leading labels preserved on `raw_name`.
Schematic nets with parsed segment groups are emitted as one grouped
`schematic_trace` connected to the matching source net and source ports, while
ungrouped wire segments still fall back to individual trace elements.
Segmentless named schematic labels, including power-symbol value labels, still
emit linked `source_trace` and `schematic_trace` records so label-only
connectivity remains visible to Circuit JSON consumers.
Every pin of a part has a `source_port` of its own, also where several pins of
the part share a name, and every net has a `source_net` and a `source_trace` of
its own, also where two names differ in case or punctuation only. A
`schematic_net_label` names the net that it sits on, which can carry the name of
another label. It keeps the kind, the shape, and the direction of its text as
`label_type`, `label_shape`, and `facing_direction`.
A power symbol stands for a net and not for a part. Its value is a
`schematic_net_label`, its graphics stay on the sheet and name that label as
`schematic_net_label_id`, and it adds no `source_component`, no
`schematic_component`, and no ports.
Every other placed symbol is a `schematic_component` of its own, also every
unit of a part in several units, and the units of one part share the
`source_component` of the part. The first placed symbol of a part keeps the
plain id, and later ones add their KiCad uuid to it. A `schematic_port` names
the `schematic_component_id` of the unit that draws its pin. Its `center` is
the end of the pin at the body. A drawn pin states `pin_length`, and its line
runs that far in the `facing_direction` to the point where KiCad connects
wires. Hidden pins and pins without length state no `pin_length`, and the port
of a hidden pin stands at that point itself. `display_pin_label` is the text
that KiCad shows at the pin. The source port of a pin with a cross states
`do_not_connect`. The numbers of pins, the fields of a symbol, and its settings
are described in [Model Format](model-format.md#canonical-schematics).
`source_project_metadata` includes serialized `conversion_stats` with summary
and element-count data, a conformance summary for generated references after
conversion, and includes parser `diagnostics` when warnings or recovery notes
were produced.

Use `CircuitJsonModelSchema.isModel(result)` to validate that a value is a
Circuit JSON array. `JSON.stringify(result)` serializes only the Circuit JSON
elements; compatibility fields are intentionally omitted from serialized JSON.

## Renderer Compatibility Fields

For compatibility, `KicadParser.parseArrayBuffer()` attaches the previous
renderer model fields directly to the Circuit JSON array. Integrations that need
the object form can call
`KicadParser.parseArrayBufferToRendererModel(fileName, arrayBuffer)` or
`CircuitJsonModelAdapter.toRendererModel(circuitJson)`.

## Common Fields

- `schema`: normalized model schema id, currently
  `urn:kicad-toolkit:normalized-model:a1`
- `sourceFormat`: `kicad`
- `kind`: `schematic`, `pcb`, `footprint-library`, `symbol-library`,
  `library-table`, `library-index`, `project-metadata`, `design-bundle`,
  `jobset`, `jobset-digest`, `design-rules`, `worksheet`, `netlist`,
  `footprint-associations`, `design-block-library`, `legacy-library`, or
  `asset-inventory`
- `fileType`: `kicad_sch`, `kicad_pcb`, `kicad_mod`, `kicad_sym`,
  `fp_lib_table`, `sym_lib_table`, `KicadLibraryIndex`, `kicad_pro`,
  `KicadProjectDesignBundle`, `kicad_jobset`, `KicadJobsetDigest`,
  `kicad_dru`, `kicad_wks`, `net`, `cmp`, `kicad_blocks`, `lib`, `dcm`,
  `mod`, or `KicadAssetInventory`
- `fileName`: original file name passed to the parser
- `summary`: compact document metadata and recovered item counts
- `diagnostics`: parser warnings and recovery notes
- `bom`: grouped component metadata where available

## Schema Contracts

The legacy renderer compatibility contract is published as a JSON Schema at
[`docs/schemas/kicad_toolkit/normalized_model_a1.schema.json`](schemas/kicad_toolkit/normalized_model_a1.schema.json).
Compatibility fields expose the same id through the top-level `schema` field,
and consumers can compare it with `NormalizedModelSchema.CURRENT_SCHEMA_ID`.
The serialized parser return value follows the Circuit JSON element array
convention.

Focused machine-readable schemas are available under
`docs/schemas/kicad_toolkit/` for the normalized root, project bundle, netlist
JSON, schematic SVG semantic metadata, schematic SVG render-operation
metadata, schematic geometry readiness, PCB SVG semantic metadata, CI artifact
bundle, contract gate, project document graph, expected-artifact manifest,
project output digest, source coverage, semantic diff, SVG/model cross-link
report, parser compatibility fuzz report, PCB route analysis, PCB statistics,
PCB layer stack, PCB layer usage, PCB fidelity diagnostics, PCB 3D model
readiness, PCB geometry readiness, PCB dimensions, PCB region semantics, PCB
rule read model, PCB rigid-flex topology, PCB ownership graph, schematic
ownership graph, schematic hierarchy graph, project BOM/PnP reconciliation,
library QA, library merge-plan, package repository index, package QA, and
schematic QA contracts.

## Schematic Fields

Schematic documents include recovered `schematic` data with sheet metadata,
symbol placements, component metadata, embedded symbol graphics, wires, buses,
labels, hierarchical sheets, sheet entries, junctions, no-connect markers,
graphical shapes, embedded file metadata, simple net metadata, and the raw
KiCad S-expression AST as `kicadAst`. Coordinates remain in recovered KiCad
sheet units until the SVG renderer maps them into SVG space.
The canonical projection distinguishes actual `schematic_sheet` page rows
from hierarchical `schematic_sheet_symbol` child boxes, preserves each child
file as `source_file_name`, and links child ports through
`schematic_sheet_symbol_id`. Hierarchical sheets take their name and file
from the fields `Sheetname` and `Sheetfile`, or `Sheet name` and `Sheet file`
in files of older KiCad versions, in any letter case as KiCad reads them.
Native sheet symbols carry the width of their outline as `lineWidth` beside
the `width` and `height` of their box, and `schematic_sheet_symbol` states
that outline width as `stroke_width`. Embedded image bytes move to
`document.assets` as `schematic-image` ToolkitAssets and are referenced by
canonical `schematic_image.asset_id`.
Parsed schematic renderer models attach renderer-sensitive geometry findings
at `schematic.geometryReadiness`.

Component entries include designator, source library id, value, footprint,
unit/convert selection, placement transform, mirror/orientation metadata,
fields, properties, and BOM exclusion metadata when present. `symbolKind` is
`power` for symbols that the source marks as power symbols and empty for
parts. Power symbols take no place in the BOM and in the component lists of
the netlist query and the project bundle.

`properties` maps the name of every property of the placed symbol to its text,
hidden or not, as on the components of a board. The names and texts are those of
the file, so `"0603"` and `"1.0"` keep their characters. Private fields are left
out, because KiCad keeps them out of its netlist and BOM; a visible one is still
a text of the drawing. Every unit of a part carries its own map.

`settings` holds what the placed symbol states beside its drawing: its fields
as `propertyRows`, `pinNamesHidden`, `pinNumbersHidden`, and `pinNameOffset` of
its library symbol, and `excludeFromSim`, `inBom`, `onBoard`, and
`doNotPopulate`.

`schematic.texts` also holds the texts that belong to the drawing of the placed
symbols, behind all other texts. They have the `sourceType` `symbol_text`, the
`ownerIndex` of their symbol, and an `id` of their own. Only the texts that the
placed unit shows in its body style are listed, without the hidden, private, and
empty ones. A symbol in its second body style shows that style instead of the
first one.

- Every angle but zero reads upwards, so `rotation` is 0 or 90. `anchor` and
  `vAlign` hold the alignment on the sheet: KiCad moves a text to the other side
  of its anchor where a turned or mirrored symbol would turn it upside down.
- `fontSize` is the height of the glyphs, `font.width` their width, `thickness`
  the pen of a bold text or of one with a pen of its own, and `strokeColor` a
  color that the library gives.
- Names of fields such as `${VALUE}` are filled in with the fields of the placed
  symbol. `${UNIT}` is the letter of its unit, which also follows the
  `${REFERENCE}` of a symbol with several units. Other names stay as written.
- The frame of a text box is a row of `schematic.rectangles` with the
  `sourceType` `text_box`. Words that are too long for the frame are not
  wrapped.

### Schematic nets

`schematic.nets` lists what the wires, labels, and pins of one sheet connect:

- Wires, labels, and pins at the same place belong together. So do a wire and
  everything that lies on it, while crossing wires need a junction.
- Pins at the same place connect without a wire, unless one of them is marked
  as not connected or has the type `no_connect`.
- Labels of one name connect all over the sheet, whatever their kind. A power
  symbol connects to the net of its value, and a hidden power input pin of a
  part to the net of its pin name. A power flag names no net.
- A net with several names takes the one KiCad prefers: global labels come
  first, then power symbols, local labels, and hierarchical labels. Names of
  the same kind go by the alphabet. A net without a name gets a generated one
  such as `UnknownNet3`.

Each row carries `name`, the wire `segments`, the `labels`, the `junctions`,
and the `sheetEntries` of the net. `pins` holds the pins of parts only, so its
length is the number of connected pins. The pins of power symbols are in
`powerPorts`.

## PCB Fields

PCB documents include recovered `pcb` data with board outline geometry, layer
metadata, declared layer definitions, primitive layer metadata, net records,
component placements, board polygons, routed tracks, routed arcs, vias, pads,
text, empty compatibility arrays for Altium-style consumers, and the
lower-level raw KiCad board model as `kicadBoard`. Summary fields expose
component, layer, outline segment, BOM, net, polygon, track, arc, via, and
board-size counts. Board outlines and cutouts can be recovered from closed
line chains, polygons, rectangles, circles, arcs, and curves when those
primitives are present in the parsed board data, including outline primitives
owned by placed footprints.

As in KiCad, only such shapes cut the board: texts, dimensions, and zones on
`Edge.Cuts` do not. A shape or a contour that repeats another one counts once.
The size of the board reaches as far as its edge, with arcs and curves followed
along their way since 1.3.70.

A file can hold several boards beside each other, and a cutout can hold another
board. Since 1.3.76, `pcb.boardPieces` lists them, the largest one first, each
with its own `minX`, `minY`, `widthMil`, `heightMil`, `segments`, and `cutouts`.
It is missing for a single board. `boardOutline` keeps the size of the whole
file, the segments of the largest board, and the cutouts of all boards. Shapes
that cross the edge of a board are cut out of every board they reach.

A part can bring along a board or cut holes. Since 1.3.78 that is told as in
KiCad: one outline around all pads of the part is a board, several outlines or
one with a pad beside it are holes. Entries of `kicadBoard.outlines` that belong
to such holes name the part in `holeOf`. Holes are no boards, do not count for
the size, and leave no trace where no board is. A file without any other edge
gets a board around everything, unless there is only a single outline.

When the edge of a file surrounds nothing, KiCad has no board. A rectangle around
everything stands in for it, with 4 mm of room. Since 1.3.79 it has the same size
in `boardOutline`, in the `pcb_board` row, in 3D, and in the drawing. Before,
only the drawing had the room. `kicadBoard.bounds` still has none. Shapes without
any area are no boards.

Coordinates projected into the public `pcb` model use mils to match the
Altium-style renderer contract. The nested `pcb.kicadBoard` model keeps raw
KiCad parser coordinates in millimeters for lower-level integrations.

Footprint-derived component placements include `componentIndex`, `designator`,
`x`, `y`, `layer`, `pattern`, `rotation`, source/description fields, value,
footprint name, properties, KiCad attribute flags, assembly/BOM exclusion
flags, mount-style hints, and nullable height metadata.

The reader accepts both `(at x y angle)` and `(transform (translate x y)
(rotate angle) (scale sx sy))`. It scales local points before rotating and
translating them onto the board. Missing scale factors default to one.
Pad and text angles are absolute. The 3D model's own transform stays separate.

The lower-level `pcb.kicadBoard` object preserves board declarations such as
`version`, `generator`, `generatorVersion`, `embeddedFonts`, `paper`,
`titleBlock`, `general`, `properties`, declared `layers`, and `setup`.
Legacy module footprint nodes are normalized into the same footprint collection
as modern footprint nodes, with their original node type preserved on
`sourceType`.

Layer records in `pcb.layers` and `pcb.primitiveLayers` include additive
metadata for canonical KiCad layer names, standard ordinals when known, layer
side, layer class, copper participation, technical-layer status, wildcard
status, and standard-layer recognition. Declared layer definitions remain
available unchanged through `pcb.layerDefinitions` and
`pcb.kicadBoard.layers`.

Pads preserve raw KiCad pad detail while also exposing Altium-style size, shape,
drill, stack, mask, tenting, thermal relief, per-layer shape/offset, custom
primitive, pin function/type, and net metadata. Supported shape names include
KiCad pad shapes such as `rect`, `circle`, `oval`, `trapezoid`, `roundrect`,
and `custom`; unknown names remain preserved on the raw pad fields and map to a
deterministic fallback shape hint. Parser helpers expose geometry-aware pad
bound points for every pad shape so rotated pads contribute
accurate lower-level footprint and board extents. `rotation` is the angle of a
pad relative to its part, and `shapeRotation` the clockwise angle with which its
shape stands on the board. `x` and `y` of a raw pad are the place of its hole.
`drillOffset` leads from there to the copper, in the frame of the pad, also on
pads without a hole. Drawing, clicks, and bounds follow it. A `trapezoid`
pad keeps its `width` and `height` in its middle. `rectDelta.x` is added to the height
of its left side and taken from that of its right side, `rectDelta.y` is added to the
width of its lower side and taken from that of its upper side. `roundrectRatio` is the
share of the shorter side that the radius of a `roundrect` pad has (0.25 if the file states
none, 0.5 at most), the same along both sides of a corner. `chamfers` names the
corners of a `roundrect` pad that are cut off, `chamferRatio` the share of the shorter
side that a cut takes from both sides (0.2 if the file states none, 0.5 at most). The
other corners are round as `roundrectRatio` states. A pad with cut corners always has
this shape, as in KiCad, whatever plain shape its file names. Custom pad primitives can
include line, circle, polygon, arc, and cubic curve geometry.
Each has a `strokeWidth` in millimeters, from `(width N)` or
`(stroke (width N))`, and `fill`. `isTemplate` marks `gr_vector` and `gr_bbox`,
which are marks for spokes and for the number and no copper. The copper of such
a pad is its anchor, round unless the pad states `rect`, and all other shapes.
`KicadPcbPadParser.geometryForPad` returns the polygon around it. For a `roundrect` pad
it returns the polygon of the centers of its corners and their `radius`; a polygon with a
`radius` covers everything that is no farther away from it.
Circuit JSON SMT pad projections map `roundrect` pads without cut corners to
rectangular pad elements with `corner_radius`. Exact 90, 180, and 270 degree rotations are folded
into width/height so simple right-angle pads stay unrotated in serialized
output; arbitrary pad angles use rotated pad shape names with `ccw_rotation`.
The projection resolves one authored copper face before emitting each SMD pad.
That same face determines the canonical `layer`, dimensions, shape, corner
radius, local offset, solder-mask coverage and margin, port layer, and component
owner. Face offsets rotate with the source pad and are folded into the canonical
pad and port center because CircuitJSON pads do not carry a separate offset
field. A bottom-only pad therefore never falls back to an absent top-face size
or to unscaled raw KiCad millimeter dimensions.
Project export converts component-owned pad centers into footprint-local
coordinates with the same inverse component rotation used for footprint
artwork.
Custom polygon pad primitives are projected as `polygon` pads with deterministic
board-space points when the primitive geometry is available.
Plated and non-plated drill projection retains circular or pill geometry,
board-space slot rotation, and pad-local drill offsets. Rectangular, rounded,
pill, circular, and custom polygon outer pads keep independent copper and drill
dimensions. The canonical plated-hole variants use `rect_ccw_rotation`,
`hole_ccw_rotation`, `hole_offset_x`, `hole_offset_y`, `rect_border_radius`,
and `pad_outline` where their source geometry requires them instead of reducing
all through-hole pads to circles.
The points of `pad_outline` count from the `x` and `y` of the row, which states
this with `pad_outline_origin: 'position'`. The outline already lies as on the
board, so these rows have no `ccw_rotation`; a slanted slot states
`hole_ccw_rotation`.

PCB drawing and copper objects use `type` values such as `line`, `circle`,
`arc`, `curve`, `polygon`, `segment`, `via`, `zone`, `dimension`, `image`,
`barcode`, `target`, and `point`. They include layer, side, material, stroke,
fill, geometry, owner, group, generated-item, and net metadata as needed by the
primitive type. Polygon and curve point lists preserve source order and flatten
inline arc segments into deterministic point sequences.
Circuit JSON output projects non-copper silkscreen and fabrication graphics to
`pcb_silkscreen_path` and `pcb_fabrication_note_path` elements. Courtyard
graphics are projected to generic `pcb_courtyard` elements and remain
compatible with shape-specific courtyard rows such as `pcb_courtyard_rect`,
`pcb_courtyard_circle`, `pcb_courtyard_outline`, `pcb_courtyard_path`, and
`pcb_courtyard_line`. Line, arc, circle, polygon, rectangle, and curve geometry
preserves normalized millimeter coordinates, stroke width, source layer, source
type, and owning PCB component ids when the graphic comes from a placed
footprint.
Filled source artwork additionally retains `fill: true`, allowing common 2D
and 3D renderers to reconstruct filled silkscreen polygons without inspecting
KiCad-native records.

A rectangle is a `polygon` drawing whose `points` are the four corners in the
order of the file. Since 1.3.73 they include the round corners that KiCad 10
states as `(radius …)`: clockwise from the upper left corner, as short lines
that stay within 0.005 mm of the arc. The radius reaches at most to the middle
of the shorter side. A dashed or dotted rectangle with round corners also has
`sides`, the lines and arcs that its dashes follow. Two corners without a side
between them are one half circle there. In a slanted part it has none, because
KiCad stores a polygon there. Rectangles of custom pads are read the same way.

Filled zone objects preserve the first contour on `points` for compatibility
and expose all recovered contours on `contours` when the source filled polygon
contains multiple point lists. Circuit JSON polygon projections keep the first
contour in `segments` and expose additive contour segment groups on `contours`.
The first of these groups is the same list as `segments`, since fills hold most of
a large board.
Only filled zones on copper are zone objects. Since 1.3.68, one on another layer
is a filled `polygon` drawing of that layer with `sourceType: 'zone'`. It has no
net, is no copper, and is not listed in `pcb.polygons` or `statistics.zoneCount`.
Circuit JSON output also emits copper-layer zone projections as
`pcb_copper_pour` polygon elements. Via layer spans are preserved when the
source declares explicit start and end copper layers.
`pcb.zoneSemantics` lists every zone and rule area with its outline in
millimeters, whether it is filled or not. Those of footprints follow the ones of
the board and state the position of their footprint as `footprintIndex`.
`layerKey` names a single layer, `layerKeys` the layers of a zone on several.
`holes` lists the outlines that are cut out of the one in `points`, where the
file has some.
Rule areas that forbid something state `isKeepout` and `keepoutTargets`, and
become `pcb_keepout` rows, see
[Model Format](model-format.md#keepouts-and-zones-of-a-board).
Components state the `uuid` of their footprint.

Text entries preserve value, transform, layer, side, mirroring, alignment, font
size, stroke thickness, visibility, and position-file exclusion metadata.
Multi-line text is preserved and rendered by the SVG renderer using the KiCad
stroke font helper. Board and footprint text variables are expanded during PCB
parsing when the referenced board, title-block, footprint, layer, or pad data is
available; unresolved variables are left unchanged.
CircuitJSON PCB text rows retain independent `font_width` and `font_height`,
`stroke_width`, the exact nine-position `source_anchor_alignment`, hidden
state, source layer/type provenance, and the appropriate canonical mirroring
field. Board and fabrication notes keep the narrower upstream
`anchor_alignment` while the additive source anchor preserves edge-center
placement for lossless rendering.
KiCad `gr_text_box` and `fp_text_box` entries and the cells of tables also
preserve `textBox` metadata with source type, shape, border, knockout, corner
points, margins, width, height, and `lineWidth` for 3D scene layout consumers.
Their text is anchored where KiCad puts it: at the corner or the middle of the
frame that its alignment names, within the margins, which follow from the
letters and the line of the frame where the file states none. Its `value` holds
the lines as KiCad draws them. Lines that are wider than `lineWidth` less the
pen are broken between words, after variables are resolved. Texts in a font face
break by the widths of the KiCad font.

Schematic root graphics, symbol graphics, wires, text boxes, and table cells
preserve authored KiCad style fields when present. Optional `strokeStyle`,
`strokeColor`, and `fillColor` values carry the source stroke type and CSS-ready
RGBA colors; renderers fall back to theme colors when these fields are absent.
KiCad stores `(color 0 0 0 0)` where no color was chosen, so that value leaves
`strokeColor` or `fillColor` absent and never means a transparent stroke or
fill. `fill` holds the KiCad fill type as stored, and `none` when the file names
no type:

| `fill`                                  | Area in the drawing                                      |
| --------------------------------------- | -------------------------------------------------------- |
| `none`                                  | empty                                                    |
| `background`                            | color of symbol bodies                                   |
| `outline`                               | color of the stroke                                      |
| `color`                                 | `fillColor`, or the color of the layer when it is absent |
| `hatch`, `reverse_hatch`, `cross_hatch` | thin lines on rectangles and circles of a sheet          |

The hatches came with KiCad 10. Their lines have the color of the stroke with an
opacity of 0.4 and half its width. All other shapes with a hatch stay empty, and
so do rectangles and circles of a symbol.

`radius` of a rectangle is the radius of its round corners, at most half of the
shorter side. Those of a sheet always state it. Since 1.3.73 rectangles of
placed symbols and of symbol libraries state it too if their corners are round.

Polylines, arcs, and Bezier curves are filled up to the straight line through
their ends, and their stroke stays open there. The stroke of a polyline is closed
only where its last point meets the first one.

`schematic.regions` holds the rule areas of a sheet with the `points` of the
file. KiCad always closes their outline, also when the file does not repeat the
first point, and draws it red unless `strokeColor` names another color. A rule
area is filled with `background` and with a color that the file names. It stays
empty with `color` or `outline` when `fillColor` or `strokeColor` is absent.

The SVG renderer paints the fills and the hatches of all these shapes of a sheet
below the symbols. The outlines of rule areas lie above the symbols and below
the wires.

Schematic text boxes and table cells preserve frame geometry, margins, fill,
font, text, and UUID metadata for deterministic SVG rendering.

## Library Fields

Standalone footprint library files emit a `footprint-library` root with
`fileType: "kicad_mod"`. The model exposes the recovered `footprint`, a
single-entry `footprints` array, flattened `pads`, footprint `drawings`,
`texts`, `models`, and `pcbLibrary.footprints` metadata. The parser reuses the
same lower-level footprint path as `.kicad_pcb` parsing, so pad geometry,
text, drawings, attributes, properties, and 3D model transforms follow the
board parser shapes.
Circuit JSON output for standalone footprint libraries also emits a PCB-like
projection at the footprint origin: one source component, one PCB component,
source and PCB ports for pads, SMT pad or hole elements, silkscreen and
fabrication text, and serialized silkscreen, fabrication, and courtyard
artwork.

Standalone symbol library files emit a `symbol-library` root with
`fileType: "kicad_sym"`. The model exposes top-level `symbols` plus
`schematicLibrary.symbols`. Each symbol preserves its KiCad library name,
item name, direct properties, pins, nested unit/body symbol records, simple
graphics grouped by primitive type, the `texts` and `textBoxes` of its drawing,
and the raw symbol S-expression node. All of them keep the coordinates of the
library, in which `y` points up. The `stroke` and the `fill` of a shape carry a
`color` where the file chose one.
Every pin, shape, text, and text box states the `unit` and, as `convert`, the
body style it belongs to. Zero stands for all of them. What a symbol holds
outside of its nested symbols belongs to the first unit in the first body style.
`pinNamesHidden` and `pinNumbersHidden` tell which pin texts the symbol hides,
and `pinNameOffset` how far the names stand from the body, or null where the
symbol leaves that to KiCad. `excludeFromSim`, `inBom`, and `onBoard` tell what
it takes part in. Each of its `propertyRows` states whether it is `hidden` or
private as `isPrivate`, and carries its `fontSize`, `hAlign`, and `vAlign`.

A symbol that extends another one of the same file, written as
`(extends "BASE")`, is complete like any other. Its pins, shapes, texts, units,
body styles, and settings are those of the symbol it extends, also over several
steps, and `baseName` states the name of the next one. Its own fields replace
those of the base with their place and look. An empty reference, value,
footprint, datasheet, or description, and empty keywords and footprint filters,
leave the text of the base; any other empty field is empty. `rawSymbol` holds
the completed symbol without `extends`, and `rawLibrary` the file as it is. A
symbol whose base is not in the file, or whose bases extend each other in a
circle, keeps the fields that the file gives and has no pins and no drawing. One
warning for each such base names the symbols, with the code
`kicad.symbol-library.missing-base-symbol` or
`kicad.symbol-library.circular-base-symbols` and with `baseName` and `symbols`
as `details`.

Circuit JSON output for standalone symbol libraries includes source components,
source ports, schematic symbol previews, schematic component placements,
schematic ports, symbol body graphics, schematic arcs, visible property text,
and port side/distance metadata so consumers can inspect the library entry
without first placing it in a sheet. The rows have the direction of a sheet:
`y` points down, `top` and `up` stand for the smaller `y`, and texts turn
clockwise. The symbols of one library lie side by side in rows from top to
bottom. The first one keeps its origin, the others are moved along the KiCad
pin grid. Every port faces away from its symbol, and `display_pin_label`
carries the text KiCad shows at the pin: its name, its number when the name is
hidden or missing, or nothing. Hidden pins keep their ports without a drawn
pin. Bezier curves are drawn as curves, and the size of a symbol follows its
curves and arcs, not their control points. The `schematic_component` states the
middle of the drawing as `center` and the origin of the symbol as `origin`, so
that the way back to KiCad finds it again.

Every unit of a library symbol is a `schematic_component` of its own, as on a
sheet. The units stand side by side in one row, each with the body and the pins
that all units share, and with its letter behind the reference: `UA`, `UB`. They
name the same `source_component` and the same `schematic_symbol`. The first unit
has the plain ids, and rows that a later unit repeats end with their unit, such
as `_unit_2`. Only the first body style is drawn. A pin that only another body
style has keeps its `source_port`.

Texts inside of a symbol follow the visible fields. Every line of a text is a
`schematic_text` of its own, because a row is drawn as one line. Names of fields
are filled in as on a sheet. As in the library export of KiCad, `${REFERENCE}`
gets no letter there, and `${UNIT}` stays as written.

The marks of the pins have the size that KiCad gives them, whatever the length
of the pin and the size of its texts:

| Shape or type of the pin               | Mark                                                 |
| -------------------------------------- | ---------------------------------------------------- |
| `inverted`, `inverted_clock`           | `schematic_circle`; the line of the pin starts there |
| `clock`, `inverted_clock`, `clock_low` | open wedge inside of the body                        |
| `edge_clock_high`                      | open wedge outside of it; the line starts there      |
| `input_low`, `clock_low`               | slope that rises from the body                       |
| `output_low`                           | slope that falls from the body                       |
| `non_logic`                            | cross at the body                                    |
| type `no_connect`                      | small cross at the end of the pin                    |

Wedges, slopes, and crosses are open rows of the type `schematic_path`. All
marks follow the areas of the body, because some of them lie on it.

Shapes of a library preview are filled as KiCad fills them:

| Fill in the library                        | Area in the preview                |
| ------------------------------------------ | ---------------------------------- |
| none given, `none`, or a hatch of KiCad 10 | empty                              |
| `background`                               | body color, without a `fill_color` |
| `outline`                                  | color of the line of the shape     |
| `color`                                    | its own color                      |

Every line states its color: the one of the file, or the ink of sheets. An
`outline` area names the same color, and so does a `color` area without a
chosen color. A line of negative width is not drawn, which is how KiCad stores
shapes without a line. The line of a polyline, an arc, or a curve stays open
when the shape is filled. Its area is a `schematic_path` of its own without a
line, and the area of an arc reaches up to the center of the arc. The way back
to KiCad writes such an arc as two polylines, one for the area and one for the
line.

Library table files emit a `library-table` root with `fileType:
"fp_lib_table"` or `"sym_lib_table"`. Rows expose KiCad nickname, plugin type,
URI, resolved URI when variables are provided, pipe-separated options,
description, enabled state, and raw row nodes.

`KicadLibraryIndexBuilder.build(entries)` emits a `library-index` root. It
combines parsed table rows with local `.pretty` footprint libraries, packed
`.kicad_sym` symbol libraries, unpacked `.kicad_symdir` symbol libraries, and
design block folders. The model exposes `tables`, `tableRows`, `libraries`,
and searchable `items` for footprints, symbols, and design blocks.
`KicadLibrarySearchIndex` provides exact, prefix, keyword, and lightweight
fuzzy lookup over those items or standalone library roots.
`KicadLibraryRenderManifestBuilder` emits deterministic render/export
descriptors with stable SVG keys for footprints, symbols, design blocks, and
mixed library-index items.

## Auxiliary Fields

`.kicad_jobset` files emit a `jobset` root with `jobs`, `outputs`, raw JSON,
and job/output counts.
`KicadJobsetDigestBuilder` emits a `jobset-digest` root with `jobsets`,
`destinations`, normalized `jobs`, `jobsByDestination`, and
`destinationsById`. It also emits `expectedArtifacts` with normalized output
type, category, format, destination, output path, and job identity rows derived
from KiCad jobset jobs and output destinations.

`.kicad_dru` files emit a `design-rules` root with `version`, custom `rules`,
component class assignments, constraints, disallow records, and raw rule
S-expression nodes.

`.kicad_wks` files emit a `worksheet` root with setup defaults, worksheet
lines, rectangles, text blocks, polygons, bitmaps, and raw worksheet AST.

Exported `.net` files emit a `netlist` root with components, component
properties, library source metadata, nets, and net nodes.

`.cmp` files emit a `footprint-associations` root with component reference,
value, and footprint association rows.

`.kicad_blocks` and `.kicad_block` folders are indexed by
`KicadDesignBlockLibraryParser.build(entries)` into a `design-block-library`
root with block metadata, schematic file references, and board file
references.

Legacy `.lib`, `.dcm`, and `.mod` files emit a `legacy-library` root with
lightweight symbol, documentation, and module inspection records. These helper
records are intentionally not a full conversion to modern `.kicad_sch`,
`.kicad_sym`, or `.kicad_mod` models. Legacy symbol rows expose recovered
`pinCount` and `graphicCount` summary fields, raw source lines, pins with unit
and convert selectors, text sizes, legacy shape tokens, normalized pin styles,
hidden/visible flags, and parsed DRAW rectangles, circles, polylines, and arcs.

## Project Loading Fields

`KicadProjectLoader` returns a loader container rather than a normalized parser
root. Direct board loads include the lower-level `board`, Circuit JSON
`documents`, `rendererDocuments` for integrations that still need the legacy
object shape, a compact `project` summary, passive `libraries` manifest,
companion `assets`, `diagnostics`, `sourceFileName`, and `sourceText`. Full
project ZIP loads include parsed
schematic and PCB Circuit JSON `documents`, `rendererDocuments`, a `project`
summary with document counts, project-level net references, grouped BOM rows,
library counts, local library item counts, companion 3D `assets`, and
diagnostics for missing hierarchical sheets. The project summary also exposes
`rootSchematic` and ordered `pages`; each page record includes `kind`,
`fileName`, `title`, `path`, `page`, and `root`.

`KicadEmbeddedAssetInventoryBuilder` emits an `asset-inventory` root with
`assets` and `assetsByKind` rows for embedded schematic files, schematic
images, worksheet bitmaps, PCB 3D model references, and companion project
assets. Model-reference rows mark `available` when a matching companion asset
entry is present.

`KicadProjectDocumentGraphBuilder` emits
`kicad-toolkit.project.document-graph.a1` reports. Graph rows include parsed
documents, project pages, linked libraries, design blocks, jobsets, generated
outputs, assets, missing-path checks, grouped path lists, and indexes by path,
kind, library kind, and generated-output source.

`KicadProjectOutputDigestBuilder` emits
`kicad-toolkit.project.output-digest.a1` reports from parsed KiCad jobsets. It
groups outputs by destination, indexes output rows by document path and
destination id, and carries the expected-artifact manifest produced by jobset
digests.

`KicadCiArtifactBundleBuilder` emits
`kicad-toolkit.ci.artifact-bundle.a1` reports for deterministic CI workflows.
The bundle includes normalized models, a project design bundle, document graph,
netlist JSON, wirelist text, BOM rows, PnP rows, schematic SVGs, per-layer PCB
SVGs, parsed-board readiness reports, schematic QA reports, asset inventory,
collected diagnostics, and a `contractGate` report. It is data only and does
not write output files.

## Project Fields

`KicadProjectMetadataParser` emits a normalized `project-metadata` root for
`.kicad_pro` JSON. It preserves KiCad `meta`, `boards`, `sheets`,
`topLevelSheets`, `textVariables`, `libraries`, `netSettings.classes`, and
`board.designSettings` rows. Board design settings normalize keyed KiCad rules
into sorted `{ name, value }` rows while preserving track width, via dimension,
diff-pair, DRC-exclusion, and default-setting collections.
Circuit JSON project export builds the default net class from `pcb_board`
minimum track, clearance, and via fields, then adds source-net classes when
`source_net` rows carry generic rule fields such as `trace_width`,
`track_width`, `clearance`, `via_diameter`, or `via_drill`. Exported footprint
properties also preserve flattened `source_component.supplier_part_numbers`
when no explicit KiCad metadata property overrides the supplier value.
Schematic project export writes source coordinates unchanged by default.
When `schematicScaleFactor` is set, page coordinates and symbol-local generated
or custom geometry are scaled together; when `schematicCenterOnPage` is also
set, scaled page content is translated to the selected KiCad sheet center in
whole steps of KiCad's 1.27 mm connection grid.

`ProjectDesignBundleBuilder` emits a normalized `design-bundle` root for
multi-document consumers. Bundle rows include `project`, `variants`, `sheets`,
`components`, `schematic_hierarchy`, `pnp`, `nets`, `annotations`, `indexes`,
and `bom`. `ProjectVariantViewBuilder` exposes an effective variant view with
KiCad DNP flags and project variant overrides applied. `ProjectNetlistExporter`
emits `kicad-toolkit.netlist.a1` JSON and deterministic line-oriented
wirelists from either a bundle or an effective variant.
`KicadPcbPickPlacePositionResolver` builds the `pnp` model from PCB component
origins and pad anchors. `KicadPcbComponentParticipationPolicy` resolves KiCad
footprint attributes into BOM, netlist, and PnP participation flags.
`KicadSchematicHierarchyGraphBuilder` emits
`kicad-toolkit.schematic.hierarchy-graph.a1` graphs from project pages and
hierarchical sheet symbols.

## Helper Report Fields

Capability inventory and readiness helpers return separate report objects. They
are not serialized into Circuit JSON arrays and do not change the normalized
model schema id.

`KicadToolkitCapabilities.inventory()` returns records with stable capability
ids, categories, safety classes, dependency labels, browser and Node support
flags, dry-run support, backup behavior, mutation behavior, output shapes, and
summaries.

`KicadReadinessReport.parseDrcReport()` and `parseErcReport()` return
normalized issue records with `category`, `severity`, `rule`, `message`, and
optional source details such as `items`, `pos`, `uuid`, `excluded`, and
`details`. Summary helpers return counts by severity, rule, and category plus a
small examples list.

`KicadReadinessReport.fabricationReadiness()` returns a parsed-board readiness
object with `ok`, `readiness`, `score`, `findingCounts`, `findings`,
`statistics`, `outline`, `connectivity`, and `bounds`. It derives those fields
from recovered parser data only.

`KicadSchematicConnectivityQaBuilder.build()` returns
`kicad-toolkit.schematic.connectivity-qa.a1` reports with counts and findings
for implicit net names, dangling labels, orphan sheet entries, unconnected
visible pins, and ambiguous junctions.

`KicadPcbRouteAnalysisBuilder.build()` returns
`kicad-toolkit.pcb.route-analysis.a1` reports with routed net counts, route
primitive counts, via counts, total routed length, per-net layers, track/arc
primitive rows, via rows, per-net layer participation, connected route groups,
track and arc length totals, and differential-pair rows when supplied by
callers.

`KicadPcbStatisticsBuilder.build()` returns
`kicad-toolkit.pcb.statistics.a1` reports with board size/centroid data, drill
and slot histograms, primitive-width histograms, KiCad layer rows, and
planning-region counters.

`KicadPcbLayerStackReadModelBuilder.build()` returns
`kicad-toolkit.pcb.layer-stack.a1` reports with KiCad setup stackup layers,
material counts, copper/dielectric roles, layer thicknesses, dielectric
properties, and stackup option summaries. Parsed PCB renderer models attach
this report at `pcb.layerStack`.

`KicadPcbLayerUsageReportBuilder.build()` returns
`kicad-toolkit.pcb.layer-usage.a1` reports with declared layer rows, used layer
rows, undeclared used-layer diagnostics, unused declared-layer indexes, and
per-kind layer indexes. Parsed PCB renderer models attach this report at
`pcb.layerUsage`.

`KicadPcbFidelityDiagnosticsBuilder.build()` returns
`kicad-toolkit.pcb.fidelity-diagnostics.a1` reports with review diagnostics for
complex pads, custom pad primitives, local pad policies, zone fill and
connection policies, explicit font faces without matching available font
assets, suspicious replacement/null/control characters in text payloads, thick
arcs, and unknown preserved source nodes. Parsed PCB renderer models attach
this report at `pcb.fidelityDiagnostics`.

`KicadPcb3dModelReadinessReportBuilder.build()` returns
`kicad-toolkit.pcb.3d-model-readiness.a1` reports with component model
references, available-asset resolution status, model formats, transforms,
fallback needs, resolved procedural package family and size for generated-body
fallbacks, footprint search keys, pad-1 orientation hints, ranked available
asset candidates, and diagnostics. Parsed PCB renderer models attach this
report at `pcb.modelReadiness`.

`KicadPcbGeometryReadinessReportBuilder.build()` returns
`kicad-toolkit.pcb.geometry-readiness.a1` reports with renderer-sensitive
geometry findings for thick arcs, curve primitives, multi-contour zones, text
boxes, custom pads, custom-pad curves, missing footprint courtyards, and
courtyard bounds that do not cover all pad geometry. Parsed PCB renderer models
attach this report at `pcb.geometryReadiness`.

`KicadSchematicGeometryReadinessReportBuilder.build()` returns
`kicad-toolkit.schematic.geometry-readiness.a1` reports with renderer-sensitive
schematic findings for Beziers, long or degenerate arcs, rounded rectangles,
multiline text frames, unusual fills or strokes, unsupported pin styles, and
symbol-owned pin or field anchors outside parsed symbol body bounds, and
unknown root graphics. Parsed schematic renderer models attach this report at
`schematic.geometryReadiness`.

`KicadPcbDimensionReadModelBuilder.build()` returns
`kicad-toolkit.pcb.dimensions.a1` reports with KiCad dimension rows, layer
keys, points, dimension text, measured values, and per-layer indexes. Parsed
PCB renderer models attach this report at `pcb.dimensions`.

`KicadPcbRegionSemanticsBuilder.build()` returns
`kicad-toolkit.pcb.region-semantics.a1` reports with KiCad copper zones, zones
beside the copper (`graphic-zone`), keepout zones, keepout target flags, hatch and fill policy metadata,
board-region rows, and layer indexes. Parsed PCB renderer models attach this
report at `pcb.regionSemantics`.

`KicadPcbRuleReadModelBuilder.build()` returns
`kicad-toolkit.pcb.rule-read-model.a1` reports with typed KiCad custom-rule
and project-rule rows, parsed constraint values, component class assignments,
net classes, diagnostics, and indexes by rule type and designator.

`KicadPcbRigidFlexTopologyBuilder.build()` returns
`kicad-toolkit.pcb.rigid-flex-topology.a1` reports with KiCad flat-stack or
region-metadata topology status, substack-region join rows, bend-line metadata,
diagnostics, and indexes. Parsed PCB renderer models attach this report at
`pcb.rigidFlexTopology`.

`KicadPcbOwnershipGraphBuilder.build()` returns
`kicad-toolkit.pcb.ownership-graph.a1` reports that group PCB primitives by
component designator, routed net, and KiCad group id.

`KicadSchematicOwnershipGraphBuilder.build()` returns
`kicad-toolkit.schematic.ownership-graph.a1` reports that group schematic pins,
texts, sheet entries, directives, rule areas, and nets by component or
hierarchical sheet ownership.

`KicadPcbReviewMetadataBuilder.build()` returns
`kicad-toolkit.pcb.review-metadata.a1` reports with routed net-class review
groups, explicit differential-pair groups when supplied by callers,
route-highlight profiles, polygon realizations, drill overlays, board assembly
model checks, and lookup indexes. Parsed PCB renderer models attach this report
at `pcb.reviewMetadata`.

`KicadPcbPlacedFootprintManifestBuilder.build()` returns
`kicad-toolkit.pcb.placed-footprint-extraction.a1` reports with
`.kicad_mod`-style output keys, primitive counts, touched layers, model
references, diagnostics, and designator/pattern indexes. Parsed PCB renderer
models attach this report at `pcb.footprintExtractionManifest`.

`KicadFootprintLibraryParityReportBuilder.build()` returns
`kicad-toolkit.footprint-library.parity.a1` reports for standalone footprint
libraries. It counts custom pad primitives, explicit pad layer sets, pad
options, drilled pads, model references, image graphics, barcode graphics, and
private graphics. Standalone `.kicad_mod` parses attach this report at
`pcbLibrary.parityReport`.

`KicadImagePayloadManifestBuilder.build()` returns
`kicad-toolkit.image-payloads.a1` reports with image-like payload byte sizes,
FNV-1a checksums, and missing-payload diagnostics for schematic images,
worksheet bitmaps, PCB images, and embedded schematic files.

`KicadHostCapabilityDiagnosticsBuilder.build()` returns
`kicad-toolkit.host-capabilities.a1` reports with sorted host capability rows,
unsupported-capability warnings, and caller-supplied fallback diagnostics.

`KicadProjectBomPnpReconciliationBuilder.build()` returns
`kicad-toolkit.project.bom-pnp-reconciliation.a1` reports with schematic BOM,
PCB BOM, PnP, effective BOM, DNP, exclude-from-BOM, and
exclude-from-position-file designator sets plus warning issues for drift.

`KicadLibraryQaReportBuilder.build()` returns
`kicad-toolkit.library.qa.a1` reports with duplicate symbol and footprint
rows, unresolved symbol footprint references, missing footprint model assets,
symbol unit mismatches, compact issues, and a nested
`kicad-toolkit.library.merge-plan.a1` report. The merge plan includes duplicate
symbol conflict classification, deterministic rename suggestions, embedded
asset rows, font dependency rows, and warning diagnostics.

`SchematicRenderOpsSidecarBuilder.build()` returns
`kicad-toolkit.schematic.render-ops.a1` reports with schematic line, pin, and
sheet-entry marker, image, frame, and stroke-text operation rows.
`SchematicSvgRenderer.render()` embeds the same contract in
`schematic-render-ops-metadata` for SVG regression workflows.

`KicadSchematicQaReportBuilder.build()` returns
`kicad-toolkit.schematic.qa.a1` reports with schematic text counts, font-family
and line-width summaries, unresolved text variables, title-block gaps, and
findings.

`KicadContractGateReportBuilder.build()` returns
`kicad-toolkit.contract-gate.a1` reports with pass/fail gates for normalized
models, netlist JSON, wirelist text, SVG/model links, and diagnostics.

`KicadJobsetDigestBuilder.build()` includes
`kicad-toolkit.project.expected-artifacts.a1` manifests with one expected
artifact row per KiCad jobset job and linked destination.

`KicadSourceCoverageReportBuilder.build()` returns
`kicad-toolkit.source.coverage.a1` reports with recursive KiCad S-expression
node coverage, supported versus preserved-only node counts, node name indexes,
and diagnostics for preserved-only node families.

`KicadSemanticDiffReportBuilder.build({ leftEntries, rightEntries })` returns
`kicad-toolkit.semantic-diff.a1` reports that compare KiCad source entries after
normalizing volatile S-expression metadata and project JSON fields. Use
`KicadSemanticDiffReportBuilder.compareText({ path, leftText, rightText })` for
single-file comparisons.

`KicadSvgModelCrossLinkValidator.validate()` returns
`kicad-toolkit.svg-model-cross-link.a1` reports with expected semantic element
keys, found SVG element keys, missing elements, orphan elements, unresolved
references, metadata element rows, and summary counts.
`KicadSvgModelCrossLinkValidator.validateSet()` performs the same checks across
multiple SVG fragments for one parsed model. The validator reads SVG markup
strings and parsed models only.

`KicadParserCompatibilityFuzzer.run()` returns
`kicad-toolkit.parser-compatibility-fuzz.a1` reports for deterministic
synthetic parser smoke cases. Each case records the parser entrypoint, source
file name, status, normalized summary, and any captured error message.

## Compatibility Rule

Consumers should treat unknown fields as additive within the same schema id.
Parser fixes may add detail, but existing field names and shapes should stay
compatible unless a new schema id explicitly documents a model migration.
