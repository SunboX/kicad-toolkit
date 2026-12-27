# kicad-toolkit 1.3.67

Sheets have the size that their file states, and fields of mirrored symbols stand on the right side.

- A sheet with a paper of its own, `(paper "User" width height)`, has that size. Until now, it got the
  frame of A4, and larger drawings ran over it.
- Papers in `portrait` are upright, and the papers A to E, USLetter, USLegal, USLedger, and GERBER
  have their own size instead of A4.
- Fields of symbols that are mirrored and turned by 90 or 270 degrees are drawn on the side of their
  anchor where KiCad draws them. The SVG drawing mirrored such a symbol before it turned it.

## Checked

- 33 made-up sheets with every named paper, upright and across, and with papers of their own: the
  sheet is as large as in KiCad 7.0.11.
- Fields at every quarter turn, with and without a mirror: the SVG drawing puts them on the same side
  as the rows of the sheet.

## Compatibility

- Entrypoints, options, and the form of the sheet are unchanged. `sheet.width`, `sheet.height`,
  `sheet.xZones`, and `sheet.yZones` have other values for the papers above.
