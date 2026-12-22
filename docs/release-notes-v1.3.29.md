# kicad-toolkit 1.3.29

Version 1.3.29 draws board texts whose letters are not as wide as high in the right size.

## Texts of boards

- KiCad states the height of a font before its width. Since 1.3.20 the boards are read that
  way, but the board drawing and the older 3D scene still took the width for the height.
  Letters came out narrow instead of wide, and lines lay too far apart.
- Texts with letters as wide as high are unchanged.

## Compatibility

- Fields, methods, and options are unchanged: `sizeX` is the width of the letters and
  `sizeY` their height.
- `pcb-scene3d-viewer` draws these texts in the right size since 1.3.32.

## Verification

- Four made-up texts, aligned to the left, to the right, and to the center, with one line and
  with two, lie where KiCad 10 draws them, to a thousandth of a millimeter.
