# kicad-toolkit 1.3.41

Version 1.3.41 states the font of the texts of a KiCad board.

## Boards

- Rows of texts with a font of their own state it as `source_font_face`, such as `Arial`. This
  holds for texts of the board, for texts of footprints, and for references and values. Texts
  without this field take the stroke font of KiCad.
- KiCad draws the letters of outline fonts a little higher than those of its stroke font, so
  tools that place letters need to know the font.

## Compatibility

- Existing fields, methods, and options are unchanged. Rows of texts in the stroke font are the
  same as before.
