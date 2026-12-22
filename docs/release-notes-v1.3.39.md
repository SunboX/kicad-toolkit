# kicad-toolkit 1.3.39

Version 1.3.39 brings dashed lines, dimensions, targets, and barcodes on the silkscreen into
CircuitJSON, as version 1.3.38 did for copper.

## Drawings on layers without copper

- Dashed, dotted, and dash-dotted shapes have one path for every dash and dot. Until now they
  were solid. As in KiCad, such a shape has no filling.
- Barcodes have one filled path for every bar. Until now they were missing. A path has no holes,
  so a bar with holes is one outline with slits that have no width.
- Dimensions and targets have all of their lines. Until now a dimension on the silkscreen was
  one line between the points it measures, and on layers for notes it had none.
- All of this holds for the silkscreen, for fabrication layers, and for layers for notes, masks,
  and paste, for boards and parts, on both sides. A dashed courtyard stays one outline, since it
  states the place that a part takes.

## Export

- The pieces go back to KiCad as lines and polygons that look the same.

## Compatibility

- Existing fields, methods, and options are unchanged. Boards with such drawings have more
  rows, and each piece has an id of its own.

## Verification

- Made-up boards and parts with every style of line, kind of dimension, and kind of barcode on
  both sides of the silkscreen, compared with the Gerber files of KiCad 10: 700.41 instead of
  700.37 mm² of barcodes, and lines and dimensions that cover the same places. Round shapes
  differ by the straight pieces that stand for them.
- 354 local boards, read only: 299 have the same rows as before, 52 differ only in dashed shapes,
  dimensions, and the counts of rows, and 3 could not be read.
