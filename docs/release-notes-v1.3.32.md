# kicad-toolkit 1.3.32

Version 1.3.32 keeps the lines and areas on the layers for notes, masks, paste, and glue of
KiCad boards.

## Drawings of boards and footprints

- Drawings on `Dwgs.User`, `Cmts.User`, `Eco1.User`, `Eco2.User`, `User.1` and following,
  `Margin`, and on the layers for masks, paste, and glue become `pcb_note_path` rows, as
  their texts already are notes. Until now they were dropped. `source_layer` names the
  layer, and `pcb_component_id` the part, unless the drawing belongs to the board itself.
- Curves run along the curve instead of through their control points, on all layers.
- Files of earlier KiCad versions state no filling. Their polygons are filled, and so are
  circles and rectangles without a line, as in KiCad. Until now this was the case only for
  polygons of the board itself.

## Compatibility

- Existing fields, methods, and options are unchanged. Boards with such drawings have more
  rows.
- Dimensions still give no lines, since only the points they measure are known. Arcs and
  areas of footprints on copper are still left out.

## Verification

- 126 made-up drawings on 14 layers, in eight parts on both sides of a made-up board, cover
  the same area as in KiCad 10, to a thousandth. Curves on the courtyard differ by up to two
  percent of the area of all drawings there.
- Drawings of earlier versions are filled as KiCad 10 fills them, for five shapes with and
  without a line.
