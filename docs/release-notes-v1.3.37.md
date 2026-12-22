# kicad-toolkit 1.3.37

Version 1.3.37 reads which texts of a KiCad board are inverted.

## Boards

- Rows of texts whose letters are holes in a filled frame, `(layer "F.SilkS" knockout)`, state
  `is_knockout: true`. This holds for texts of the board, for texts of footprints, and for
  references and values. Until now the frame was lost, also when such a board was exported
  again.

## Compatibility

- Existing fields, methods, and options are unchanged. Rows of other texts are the same as
  before.

## Known limits

- Text boxes keep their inversion in the native model only.
