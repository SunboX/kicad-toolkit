# kicad-toolkit 1.3.53

Slanted texts turn as in KiCad, whether they are mirrored or not.

## Turns of texts

- KiCad counts the angle of a text against the clock as seen from the top, on both sides of the
  board. The board view turned texts that are mirrored on the top or on a layer without a side, and
  texts on the bottom that are not mirrored, the other way.
- Mirrored text boxes turned the wrong way on both sides. Text boxes of parts now turn with their
  part.
- Clicks take the direction in which a text is drawn. Until now this was so only on the bottom.
- Silkscreen and copper texts of native 3D scenes turn alike.

## Compatibility

- CircuitJSON rows state the angles of texts on the bottom with the clock, as that side is seen, and
  all others against it. Rows of texts of boards and parts are the same as before. Two kinds of
  rows now follow the rule as well: texts of dimensions whose mirror contradicts their side, and
  text boxes on the bottom or in turned parts.
- The 3D view of these rows needs pcb-scene3d-viewer 2.0.4.
