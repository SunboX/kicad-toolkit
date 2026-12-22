# kicad-toolkit 1.3.46

Drilled pads with a form of their own (`hole_with_polygon_pad`) follow CircuitJSON.

- The points of `pad_outline` count from the `x` and `y` of the pad. Until now the toolkit
  wrote points of the board there, so other programs drew the copper of such pads far away from
  its hole. The new field `pad_outline_origin: 'position'` tells these rows from earlier ones.
- `ccw_rotation` would turn the copper of such a pad together with its slot, but the outline
  already lies as on the board. A slot along an axis therefore states its sides as `hole_width`
  and `hole_height` without an angle, any other slot its angle as `hole_ccw_rotation`.
- The export to KiCad reads rows of other programs the same way, and turns outline, slot, and
  the distance between them by `ccw_rotation`. Until now only the slot was turned.

## Compatibility

- The export still reads rows that earlier versions wrote, and makes the same KiCad board of them.
- Rows need circuitjson-toolkit 1.4.20 or later to be drawn, and pcb-scene3d-viewer 1.3.39 or
  later in 3D.
