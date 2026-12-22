# kicad-toolkit 1.3.42

Version 1.3.42 draws KiCad pads with a form of their own as wide as KiCad does, and clicks meet
all of their copper.

## Pads with a form of their own

- Lines of such pads have the width that the file states as `(width N)`, as KiCad
  writes it. Until now only `(stroke (width N))` was read, and the lines were too thin.
  A line without a width is 0.1 mm wide, as in KiCad.
- Clicks meet the whole pad: areas, lines, arcs, curves, and the anchor, also of turned pads and
  on the bottom. Free areas inside stay free. Until now only the anchor was met.
- An anchor that no area covers is drawn below the shapes. It is round unless the pad states
  otherwise.
- Rectangles and the arcs of files up to KiCad 5 are read. An area that does not state its
  filling is filled.
- Marks for spokes and for the number of a pad are no longer drawn, since they are no copper.
- The box around a part contains all of its pads.

## CircuitJSON and export

- The outline of such a pad surrounds the anchor and all shapes with the width of their lines.
  Until now it was the first area alone, or a rectangle in the size of the anchor. The exported
  KiCad pads have the same outline.
- An outline has no holes, so free areas inside and pieces apart from each other are joined with
  it by slits and bridges that have no width.

## Compatibility

- Existing methods and options are unchanged. The shapes of a pad can have the new field
  `isTemplate`. `KicadPcbPadParser.geometryForPad` returns a polygon for such pads, as before,
  now around all of the copper.
- Pads that open only the paste mask follow the same rules, so their anchor counts too.

## Known limits

- A hole beside the middle of its pad is still drawn in the wrong place, for all forms of pads.

## Verification

- 25 made-up pads on both sides, turned and not, compared point by point with `pcbnew` of
  KiCad 10: clicks, outlines, and exported pads cover the same places, except for the pad with
  a hole beside its middle. Round shapes differ by the straight pieces that stand for them.
- 1146 pads of KiCad's own footprint library: 840 outlines were off by more than 1 % before,
  now one is by 1.1 %, a ring where the outline here is nearer to the exact ring.
