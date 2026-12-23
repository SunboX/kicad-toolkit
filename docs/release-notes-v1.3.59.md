# kicad-toolkit 1.3.59

Reference, value, and the other fields of a symbol keep their place and their font when the symbol
goes back to KiCad.

## Fields of symbols

- Hidden fields were written to a usual place in the usual font. They now keep their place, their
  font, and their alignment, also those of turned and mirrored symbols and of library symbols.
  Rows state them in `metadata.kicad_symbol.properties` as `at` and `effects`.
- Every unit of a part keeps its own places and tells itself which fields are hidden.
- A reference and a value with the same words could change places. Rows now name the field of a text
  as `source_text_kind`, as rows of boards do.
- Fields keep the color that their font states.
- Letters that are not as wide as high keep both sizes. Sheets were read with width and height
  exchanged, which also concerned the view of texts and labels. Rows state the width as
  `font_width`.
- An italic field of a turned or mirrored symbol stood an eighth of its height too far to one side.

## Compatibility

- Rows without these entries are exported as before.
