# kicad-toolkit 1.3.38

Version 1.3.38 completes the drawings on copper: gaps of dashed lines, dimensions, barcodes,
targets, and copper without solder mask.

## Drawings on copper

- Dashed, dotted, and dash-dotted shapes on copper have one `pcb_trace` for every dash and dot.
  Until now they were solid, which could join copper that is apart. As in KiCad, a dash is 11,
  a dot 0.2, and a gap 4 times as long as the line is wide, and such a shape has no filling.
- Dimensions, targets, and barcodes on copper are copper. KiCad files state only what these
  items show, so the toolkit now computes their lines and bars: all five kinds of dimensions,
  QR codes, Micro QR codes, Data Matrix, Code 39, and Code 128, also cut out of a plate.
- Shapes and tracks that lie on a copper layer and its mask layer state
  `is_covered_with_solder_mask: false`, so 3D views can show them bare. Tracks and arcs of
  KiCad 9 that name two layers keep their layer; until now arcs of this kind were lost.
- All of this holds for boards and parts on both sides.

- Texts of dimensions keep their angle. Until now they were level.

## Drawings in the board view

- `PcbSvgRenderer` draws the gaps of dashed shapes on all layers, the lines and arrows of
  dimensions, and real barcodes instead of an empty frame.

## Export

- Dashes, dimensions, and barcodes go back to KiCad as lines and areas that look the same.
  KiCad polygons have no holes, so an area with holes becomes one outline with slits.
- Copper without solder mask goes back as one shape on both layers. Only files with such
  copper state the format of KiCad 9; all others stay as they were.

## Compatibility

- Existing fields, methods, and options are unchanged. Boards with such drawings have more
  rows.

## Verification

- Made-up boards and parts with every style, kind of dimension, and kind of barcode on both
  sides, compared with the Gerber files of KiCad 10: the area differs by 0.03 mm² or less,
  except for dotted Bézier curves.
- 1001 made-up barcode texts, compared with the modules that KiCad 10 draws. All QR codes
  are equal; nearly all of the others are, the rest being texts too long for their code or
  codes with the same content in another form.
- 347 local boards: 301 have the same rows as before. The others differ in dimensions, of which
  all 33 texts looked at have the angle that KiCad gives them, and in arcs without solder mask.

## Known limits

- KiCad draws images on no layer in Gerber, 3D, or STEP, so they have no rows.
- KiCad leaves dimensions and targets out of its STEP export, though they are in its Gerber
  files and its 3D view. The toolkit has them as copper.
- The dots of a dotted Bézier curve can lie up to one gap beside those of KiCad.
- QR codes have no Kanji mode. Such texts give a valid code that looks different.
