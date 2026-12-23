# kicad-toolkit 1.3.48

Version 1.3.48 keeps the mark of unlocked texts in exported parts and draws the anchor of pads
with own shapes in its true size.

## Unlocked texts of parts

- KiCad keeps the texts of parts readable from below or from the right, unless they are unlocked
  from this rule. An exported part lost this mark when the text stood upright in it. Placed again
  at more than 90 and up to 270 degrees, KiCad then turned the text, which stood on its head on the
  original board.
- Rows of texts, fields, and dimensions of a part now state `is_unlocked: true` for such texts, and
  the exporter writes the mark back. A text that stands upside down stays unlocked without it.

## Pads with own shapes

- The anchor of such a pad and its areas without a line of their own were drawn 0.08 mm too large
  all around. Their border grew with the board, since shapes do not inherit `vector-effect` from
  their group. They now have the same thin border as plain pads.

## Compatibility

- Existing fields, methods, and options are unchanged. `is_unlocked` is new and stands only on
  texts that the file unlocks.

## Verification

- The new tests fail without the changes.
- Local boards, read only: apart from the new mark, all have the same rows as before.
