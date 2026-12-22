# kicad-toolkit 1.3.47

Trapezoid pads have the form that KiCad gives them.

## Trapezoid pads

- The first value of `rect_delta` changes the height of a pad, the second one its width. The
  board view had both the wrong way round: with `(rect_delta 0 0.4)` the right side was higher
  than the left one, where KiCad makes the lower side wider than the upper one.
- Clicks and bounds follow the trapezoid. They took a full rectangle.
- CircuitJSON rows of trapezoids state their outline: surface pads as `polygon`, drilled ones as
  `hole_with_polygon_pad`, and paste openings with `points`. They were rectangles, and so were
  the pads in 3D views, in exported boards, and in boards and footprints exported to KiCad.
- Rows of footprint files (`.kicad_mod`) read the pad of the file in the same way as rows of
  boards. Pads with a form of their own now have their anchor there too, which was missing.

## Compatibility

- Methods and fields are unchanged. Rows of trapezoids have another `shape`; `x` and `y` stay.
- Exports to KiCad write trapezoids as pads with a form of their own and the same copper.

## Verification

- A made-up board with 72 trapezoids, on both axes and with both signs, turned, on both sides,
  with and without a hole, compared with KiCad 10: drawing, rows, and the board exported to KiCad
  have the same corners, and none of 732,836 clicks differs. In 3D and in exported boards the
  copper of each pad agrees to 0.003 mm²; before, it was wrong by up to 1.7 mm².
