# kicad-toolkit 1.3.15

Version 1.3.15 draws the shapes of a sheet as KiCad does. Rule areas used to be
missing, polylines ran back to their start, and hatched shapes were filled.

## Rule areas

- The native SVG renderer draws the rule areas of a sheet. They were read but
  never drawn.
- Their outline is red and always closed, also when the file does not repeat the
  first point. A color, a width, and a pattern of the file are kept.
- A rule area is filled when the file names a color for it or asks for the color
  of symbol bodies.
- The fill lies below the symbols that the area surrounds, and the outline above
  them.

## Open polylines

- The stroke of a polyline is closed only where its last point meets the first
  one. Filled polylines had a line between their ends, and so had every polyline
  of a sheet with three or more points.
- The area of a filled polyline still ends at the straight line between its
  ends.
- A filled polyline with two points is a line with round ends. Its stroke ran
  back to the start, which cut the ends off.

## Fills

- `(fill (type color) (color 0 0 0 0))` means that no color was chosen. The shape
  is then filled with the color of its layer. It was drawn transparent.
- The hatches of KiCad 10 (`hatch`, `reverse_hatch`, `cross_hatch`) are thin
  lines in the color of the stroke, at the places where KiCad draws them. The
  whole area was filled.
- KiCad hatches only the rectangles and circles of a sheet. Polylines, arcs,
  text boxes, rule areas, and all shapes of a symbol stay empty.
- The fills and hatches of all these shapes of a sheet lie below the symbols.
  The place of a shape in the file used to decide about that.

## Circuit JSON

- `is_filled` is `false` for every shape with a hatch.
- The path of a rule area ends at its first point, and its `stroke_color` is red
  where the file names none.
- A fill without a chosen color states the color of the layer as `fill_color`.
- A filled open polyline of a sheet is still one `schematic_path` with the
  points of the file. The renderer of Circuit JSON draws such a row as a closed
  area, so the open side shows only in the native SVG.

## Compatibility

- Parser options, document envelopes, and renderer method signatures are
  unchanged.
- In the native model `fillColor` is absent where no color was chosen, as
  `strokeColor` already was. The `color` of a rule area is `#ff0000`.
  `isSolid` is `false` for a hatched polyline.
- The native SVG has new marks: `schematic-rule-area` for rule areas and
  `schematic-shape-hatch` for hatches.
- The stroke of an open polyline is still a `schematic-polygon`, but its path no
  longer ends with `Z`.
- Sheets without these shapes give the same Circuit JSON, the same native model,
  and the same SVG as before. Boards and libraries are unchanged.

## Verification

- Tests with made-up sheets cover each of these shapes in the native SVG and in
  Circuit JSON. The places of the hatch lines come from an export of KiCad 10.
  All of these tests fail with 1.3.14, except the one for colors that only
  resemble the four zeros.
