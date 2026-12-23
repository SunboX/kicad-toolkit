# kicad-toolkit 1.3.50

Pads with cut corners (`chamfer`) have the form that KiCad gives them, everywhere.

## Cut corners

- Clicks and bounds follow the cut corners and the round ones beside them. They took a full
  rectangle.
- CircuitJSON rows of such pads state their outline: surface pads as `polygon`, drilled ones as
  `hole_with_polygon_pad`, and paste openings with `points`. They were rectangles with round
  corners, and so were the pads in 3D views, in exported boards, and in boards and footprints
  exported to KiCad.
- The board view drew the cut corners, but left the other corners sharp where the pad states
  round ones.
- KiCad cuts the corners of every plain pad that states `chamfer`, also of a `rect` or `oval` one,
  and takes a fifth of the shorter side if no `chamfer_ratio` is stated. The parser does the same.

## Compatibility

- Methods and fields are unchanged. Rows of pads with cut corners have another `shape`; `x` and `y`
  stay. Pads without cut corners are the same as before.
- Exports to KiCad write these pads as pads with a form of their own and the same copper.
- A `chamfer_ratio` above 0.5, which KiCad does not offer, counts as 0.5.

## Verification

- The new tests fail without the changes.
- A made-up board with 108 such pads, single, some, and all corners, sharp and mixed with round
  ones, turned, on both sides, with and without a hole, compared with KiCad 10: drawing, rows, and
  the board exported to KiCad agree to 0.002 mm, and none of 1,100,050 clicks differs; before,
  12,010 did. In 3D and in exported boards the copper of each pad agrees to 0.005 mm²; before, it
  was wrong by up to 0.98 mm².
- 27 local boards, read only: the 121 pads with cut corners agree with KiCad to 0.0011 mm, and the
  other 3,262 pads and their rows are the same as in 1.3.49.
