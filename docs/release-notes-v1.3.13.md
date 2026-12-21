# kicad-toolkit 1.3.13

Version 1.3.13 opens schematics whose symbols contain a Bezier curve and draws
the curves with the fill that KiCad gives them. One such curve used to cost the
whole sheet.

## Bezier curves on sheets and in symbols

- A Bezier curve in a library symbol no longer makes its sheet fail with
  "CircuitJSON element schematic_path does not match the pinned upstream
  schema". The fill of such a curve was never read, so `is_filled` was an empty
  text instead of `false`.
- Curves in symbols keep their fill and its color, as the other shapes do.
- The native SVG renderer fills curves. The area ends at the straight line
  through both ends of the curve, and the stroke stays open there, as in KiCad.
  Filled arcs are drawn the same way.
- A curve with a hatch of KiCad 10 (`hatch`, `reverse_hatch`, `cross_hatch`)
  stays empty, because KiCad hatches closed shapes only.

## Symbol library previews

- The preview of a symbol library draws Bezier curves as curves, in the same 24
  segments as on a sheet. It drew straight lines through their control points.
- The size of the symbol, the distance of its ports, and the place of the
  symbols beside it follow the curve, not its control points.
- The path of a curve states whether it is filled.

## Circuit JSON

- `is_filled` is `true` or `false` for every `schematic_rect`,
  `schematic_circle`, and `schematic_path` of a sheet, also for graphics that
  name no fill.

## Compatibility

- Parser options, document envelopes, and renderer method signatures are
  unchanged.
- Curves of symbols in the native model gain `fill` and, when the file names a
  color, `fillColor`. Curves on the sheet had both already.
- The native SVG has a second path with the class `schematic-shape-fill` for a
  filled curve, as for the other filled shapes.
- Sheets and symbol libraries without a Bezier curve give the same Circuit
  JSON, the same native model, and the same SVG as before.

## Verification

- Tests with made-up sheets cover curves in symbols and on the sheet with every
  fill of KiCad and every hatch, the width, color, and pattern of their line,
  and all twelve orientations of a symbol against the places where KiCad 10
  draws the curve in its own export. The same fills are checked on polylines,
  rectangles, circles, arcs, and rule areas.
- Tests with a made-up symbol library cover the drawn curve, its fill, and the
  size of its symbol. All of these tests fail with 1.3.12, except the one for
  the other shapes in Circuit JSON.
