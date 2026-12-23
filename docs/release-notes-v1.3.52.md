# kicad-toolkit 1.3.52

Rectangular pads with round corners (`roundrect`) are drawn and hit as KiCad fills them.

## Round corners

- The board view drew the corners of pads that are not square as pieces of an ellipse. The radius is
  now a share of the shorter side in both directions, as in KiCad, and at most half of it.
- Clicks and bounds took the full rectangle. They now follow the round corners, also on turned and
  drilled pads and on both sides of the board.

## Compatibility

- CircuitJSON rows of these pads are the same as before: rectangles with a `corner_radius` or
  `rect_border_radius`. So are 3D views and boards exported to KiCad.
- `KicadPcbPadParser.geometryForPad` returns another polygon for these pads: the centers of the round
  corners and, as `radius`, the reach around them. The bounds and clearances of `Geometry` count this
  radius. Other pads are the same as before.
- `KicadPcbPadParser.pointsForPad` returns two corners of the bounds of such a pad. The bounds of
  turned parts can be a little smaller.

## Verification

- The new tests fail without the changes, except for those that keep rows and sharp corners as they
  are.
- A made-up board with 144 pads, with ratios from 0 to 0.7 and without one, wide, tall, and square,
  turned, on both sides, with and without a hole, compared with KiCad 10: the drawing agrees to
  0.0021 mm, before it was wrong by up to 0.099 mm. None of 1,466,824 clicks differs, before 12,586
  did.
- 338 local boards, read only: rows, exported boards, and all pads of other shapes are the same as in
  1.3.51. 705 round pads of 15 of these boards agree with KiCad to 0.0021 mm, before they were wrong
  by up to 0.106 mm.
- Reading, drawing, and clicking are as fast as before.
