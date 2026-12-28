<!--
SPDX-FileCopyrightText: 2026 André Fiedler

SPDX-License-Identifier: CC-BY-SA-4.0
-->

# Testing

Run the complete suite:

```bash
npm test
npm run check:features -- --strict
npm run benchmark
npm run check:format
```

The tests cover:

- the exact shared root/package contract, canonical document and project
  envelopes, direct ZIP loading, common services, workers, progress,
  cancellation, archive safety, and typed errors
- progress within made-up boards, sheets, and archives of both, on a clock that
  gives a row for every report: the work never goes back, no single step is a
  large part of it, files count by their size, and a listener does not change
  the result
- cloned worker transport for multi-entry projects, full binary assets,
  asset-inclusive limits in `none` mode, caller-buffer isolation, and explicit
  transferable-buffer ownership
- exhaustive provenance-bound preservation of the native 1.0.29 API from the
  packed extension namespace
- historical native regression comparisons plus absolute runtime ceilings for
  the new canonical parser and project paths
- S-expression parsing and KiCad source decoding for `.kicad_sch` and
  `.kicad_pcb` entrypoints
- KiCad project ZIP expansion, project summary recovery, hierarchical sheet
  diagnostics, companion asset discovery, and direct board loading
- Projects in ZIP archives against the same project as a folder, damaged files
  and unreadable archives beside readable ones, archives inside archives, and
  files of other programs with the suffixes `.net`, `.cmp`, `.lib`, `.dcm`,
  and `.mod`
- PCB layer side resolution, net recovery, footprint transforms, pad detail,
  padstack metadata, copper segments, routed arcs, vias, zones, board outlines,
  BOM rows, and normalized model schema ids
- Pieces of the board edge with gaps up to the size that KiCad closes, notches,
  cutouts, arcs, larger gaps, and corners that lie next to each other
- Drawn boards of made-up edges: slots, circles, rectangles, and curves that cut
  the board, also from parts, boards within cutouts and side by side, round
  boards, open and repeated edges, loose lines, and notes on the edge layer
- Slots across the edges of boards, cutouts that cross each other, and parts that
  cut holes into a board, beside it, or into a file without an edge
- The board that stands in for a missing edge: same size in the drawing, the
  model, the `pcb_board` row, and 3D
- Outlines for 3D views and exports from open and repeated edges, loose lines,
  and curves, and the size of boards with long arcs
- Zones with 200,000 corners from the file to the drawing, clicks, and distances
- Layer metadata aliases/classes/wildcards, analytic pad geometry bounds,
  capability inventory records, DRC/ERC report normalization, and parsed-board
  readiness summaries
- Schematic symbol recovery, embedded library graphics, labels, hierarchical
  sheets, metadata item families, simple net recovery, and BOM rows
- Schematic nets of made-up sheets: power symbols on wires and on pins, hidden
  values, power flags, hidden power input pins, pins that meet without a wire,
  pins marked as not connected, nets with several names, crossing wires, and
  the same nets in Circuit JSON with one port for every pin and one trace for
  every net
- Placed symbols of a made-up sheet: a part in two units with one schematic
  component for every unit and one source component for the part, ports that
  name their unit and the length of their pin, hidden pins and pins without
  length, the outline width of hierarchical sheets, their name and file in
  every spelling, also in the pages of a project, and the KiCad export of a
  part in several units
- Properties of placed symbols on made-up sheets: hidden and visible ones, part
  numbers with leading zeros, private fields, units with different properties,
  parts without a number of their own, sheets without custom properties, and the
  part numbers and the type of the source component
- Bezier curves of made-up sheets, symbols, and symbol libraries: every fill of
  KiCad, hatches, the line of the curve, every orientation of its symbol against
  the places where KiCad draws it, the closed area and the open stroke in the
  native SVG, and the same fills on every other shape
- Shapes of made-up sheets: the outline, the color, the fill, and the paint
  order of rule areas, polylines that end where they start and others, fills
  without a chosen color, and the hatches of KiCad 10 with the places of their
  lines in the export of KiCad, each in the native SVG and in Circuit JSON
- Boards on the way to KiCad: a made-up part with every kind of pad on both sides
  and at six angles, read from the exported file without code of the exporter,
  and rows of KiCad, Altium, tscircuit, and unnamed software with the direction
  and the sense of their angles; fields, lines, fills, and 3D models of parts;
  vias that two rows describe; pads whose part is missing
- Copper layers on the way to KiCad: vias that end inside of the board, that list
  all layers in between, or that a route names with fewer layers, and pads on
  deeper layers than CircuitJSON names
- Pads of made-up boards: turned free outlines, pads without a number, openings
  of the paste mask, holes beside their copper, and round corners
- Numbers, texts, and attributes of the SVG markup, and the plain drawings of a
  made-up board and a made-up sheet against the complete ones
- Joined tracks and silkscreen lines of a made-up board: only neighbors of one net,
  layer, part, and look, at most 16 in one element, and the same order of all objects
- Marks of the objects that a page fades or hides together, on a made-up board with
  parts on both sides and drawings on every kind of layer: side of the part, purpose of
  the layer, tracks or zones for what is drawn on copper, and no marked element within
  another
- The document that a viewer wants first: the order of reading, drawings equal to those
  of the finished documents, archives, files that cannot be read, errors of the viewer,
  and the names of nets with slashes, signs, and equal simple names
- Rows of filled areas, their numbers, and the net rows of a board, for boards with and
  without a list of nets
- Slanted texts of a made-up board on both sides, mirrored and not, of parts and
  of the board: the turn of the drawing and of the click area, copper texts in
  3D, dimensions, and text boxes, against the angles KiCad draws
- Text boxes and table cells of a made-up board: places by alignment, margins, angle,
  mirror, and turned part, and the breaks of lines that are too long, against KiCad
- Numbers of pads and pins on the way to KiCad: empty and missing lists of names,
  beside named pads and alone, pads of the board, numbers that only the pad or only
  the pin on the sheet states, free numbers, shared names, the number `0`, a
  footprint on its own, selected parts, and the way back
- Footprint files of parts, projects, and libraries state the version of their format
- Holes without copper, round corners, filled shapes, further user layers, and traces of
  parts in exported footprints
- Pad numbers of made-up boards that look alike, such as `1`, `+1`, `01`, and `1E2`,
  with and without quotes in the file, and the source ports of these pads
- Parts of made-up boards that repeat a reference: ids of all their rows, with
  and without unique ids in the file, references that look like positions, and
  the way back to KiCad
- Keepouts of made-up boards: rectangles and other outlines, layer lists, rule
  areas that forbid nothing or leave words out, areas inside of footprints, and
  the way back to KiCad; zones without a fill
- Filled zones of made-up boards beside the copper: they look like polygons drawn on
  their layer, show only on their side, have no net, cannot be selected as copper, and
  reach 3D silkscreen, CircuitJSON, and KiCad as drawings
- Drawn keepouts of made-up boards: outlines with arcs and holes, areas of
  footprints, sides, layers, and what they forbid, areas that are not drawn, their
  place above the copper and below pads, and that they are no copper, belong to no
  net, and cannot be selected
- Boards of KiCad 7 and older: properties without a place, arcs with an angle,
  and copper layers with names of their own
- Previews of made-up symbol libraries: their direction, the side and distance
  of every pin, turned and aligned texts, rows of symbols from top to bottom,
  every fill of KiCad on every shape, shapes without a line, the order of
  areas, the slice under a filled arc, and the way back to KiCad
- Units of made-up symbol libraries: units side by side with their letters and
  ids, content that all units share, the first body style alone, texts and text
  boxes with every line, the mark of every pin shape against the places where
  KiCad draws it, and the pins of all units on the way back to KiCad
- Derived symbols of made-up libraries: pins, shapes, texts, units, body styles,
  and settings of the base, fields that replace those of the base or stay empty,
  several steps in any file order, missing bases, bases in a circle, the
  preview, and the way back to KiCad
- Texts inside of placed symbols on made-up sheets: every rotation and mirror
  axis against the places where KiCad draws them, hidden and private texts,
  names of fields, pens, colors, text boxes, units and body styles, each in the
  native model, the native SVG, or Circuit JSON
- The way of made-up sheets to KiCad and back: every row of turned and mirrored
  symbols, of units, fields, and settings, of hidden pins, of labels in every
  direction, of power symbols, and of drawings of the page, and the pins of
  every net
- The way of made-up symbol libraries to KiCad and back: pins around the origin
  of their symbol, pins without a number, shapes and texts, units, fields, and
  names that differ only in their signs
- Schematics of other sources on the way to KiCad: the direction of `y` with
  everything that tells it, wires that miss their pin, junctions, crossing
  wires, parts of a net that do not touch, nets with the same name, labels
  beside their net, lines with and without traces, and parts without a drawing
- Units of 3D models: VRML, glTF, and other formats in the rows of a board, and their
  scale on the way to KiCad and back
- Place, font, and alignment of the fields of symbols on their way through the
  rows back to KiCad, hidden or not, turned or mirrored, and in every unit
- Fields and settings that differ between the units of a part, and the numbers of units
  in any order and with gaps
- Texts of made-up sheets against the places where KiCad draws them: fields of
  turned and mirrored symbols, texts at every angle and alignment, and text
  boxes
- Size and zones of sheets with named papers, upright papers, and papers of their
  own, and papers without a usable size
- The side on which the SVG drawing puts the fields of turned and mirrored symbols
- Schematic SVG, side-resolved PCB SVG, BOM HTML, KiCad stroke text, pad stroke,
  and static 3D summary renderers
- Non-interactive PCB 3D scene-description builders, package fallback logic, and
  model registry behavior
- Package entrypoints, documentation files, example server behavior, and project
  structure constraints

Fixture data must remain repo-owned and fake. Do not add native provided KiCad
files, real customer identifiers, real vendor identifiers, or
source-descriptive fixture names.
