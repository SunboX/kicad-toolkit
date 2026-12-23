# kicad-toolkit 1.3.57

Texts of text boxes and table cells on boards lie where KiCad draws them.

## Places

- Texts started at the first corner of their frame. They now lie at the corner or the middle that
  their alignment names, within the margins of the frame, at every angle, mirrored or not, and in
  turned parts.
- Files that state no margins get those of KiCad, which follow from the height of the letters and
  the line of the frame.
- Cells of tables follow the same rules, and turn with their part.

## Lines

- Lines that are wider than their frame are broken between words as KiCad does, after variables of
  the text are resolved. Until now they ran out of the frame.

## Exports

- Rows of CircuitJSON carry the new places and lines, so boards, parts, and 3D scenes that are made
  from them follow as well.
- Texts of boxes in exported parts are marked as unlocked, so KiCad no longer turns some of them
  upright.

## Compatibility

- `value` of these texts now holds the line breaks. `textBox.lineWidth` is new, and table cells
  carry `textBox` as well.
- Texts in a font face break by the widths of the KiCad font, so their breaks may differ from KiCad.
