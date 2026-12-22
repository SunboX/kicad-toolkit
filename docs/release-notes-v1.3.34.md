# kicad-toolkit 1.3.34

Version 1.3.34 keeps the shapes that a board itself draws on copper.

## Drawings of boards on copper

- `gr_line`, `gr_arc`, `gr_curve`, `gr_rect`, `gr_circle`, and `gr_poly` on a copper layer,
  and the borders of text boxes and tables there, become `pcb_trace` rows, and filled shapes
  `pcb_copper_pour` rows. Until now they were dropped, so logos, antennas, and copper areas
  were missing in 3D views and in exported assemblies.
- The rows have no `pcb_component_id`. If KiCad states a net for a shape, they name it.
- Large arcs and circles on copper, also those of footprints, have more straight pieces, so
  that they stay within 0.01 mm of the curve.

## Export

- A board exported to KiCad has these shapes as drawings with their net again, not as tracks
  or zones.

## Compatibility

- Existing fields, methods, and options are unchanged. Boards with such drawings have more
  rows, and their copper appears in 3D.
- Dashed and dotted lines on copper are solid, as on other layers. Dimensions, pictures, and
  barcodes on copper have no copper rows.

## Verification

- 40 made-up shapes on both outer layers, drawn by the board and by footprints, cover the same
  area as in the STEP export of KiCad 10.
- 78 local boards with 99 layers of drawn copper, compared with the outlines that KiCad 10
  itself computes: 0.18 % of the area differs on average.
