# kicad-toolkit 1.3.49

Version 1.3.49 keeps the font of texts and fields when boards, parts, and symbols are written
back to KiCad.

## Fonts of texts

- An exported text lost its font face, such as Arial, and came out in the stroke font of KiCad.
  Bold, italic, and the distance of lines were lost too. Texts and fields of boards and parts, the
  texts of dimensions, and the texts and fields of symbols and sheets now keep them.
- Rows state them as `source_font_face`, `is_bold`, `is_italic`, and `line_spacing`, each only
  where the font differs from the usual one.
- Bold and italic are read in both notations of KiCad, `bold` and `(bold yes)`, everywhere.

## Pens of texts

- A text whose file states no pen had a pen of 0.12 mm in rows of parts, whatever its size. It now
  has the pen that KiCad derives from its letters.
- The exporter stated a pen for such texts, and KiCad then drew them a little further to the side.
  It now leaves the pen to KiCad. Rows mark these texts with `is_stroke_width_derived`.
- Texts of symbols and sheets keep a pen of their own. Without one the exporter no longer states
  0.15 mm, which made bold texts thin.

## Compatibility

- Existing fields, methods, and options are unchanged. The new fields stand only on texts that
  need them.
- Texts in the stroke font with a stated pen are written as before.

## Verification

- The new tests fail without the changes.
- Made-up parts with 41 fonts on both sides and at three angles, 172 texts and fields: KiCad draws all
  of them as on the original board. Before, 164 had another font or pen.
- Made-up symbols with 36 fonts: all drawings of `kicad-cli` equal those of the original. Before,
  2 did.
- 207 parts of 64 local boards, read only: all 1054 texts have the same font and pen as in the
  original, before 19 did not.
