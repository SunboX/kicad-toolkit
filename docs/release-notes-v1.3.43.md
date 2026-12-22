# kicad-toolkit 1.3.43

Version 1.3.43 turns the texts of dimensions the way KiCad does.

## Texts of dimensions

- KiCad keeps the texts of footprints readable from below or from the right. For dimensions the
  toolkit took the angle from the file instead, so their text stood on its head at angles above
  90 and up to 270 degrees. This happened to turned parts on both sides, for leaders, radii, and
  linear dimensions, on copper and on all other layers.
- Texts that the file unlocks from this rule keep their angle.
- On a board the rule holds for dimensions whose text follows their line. KiCad writes such
  texts with a readable angle, so only files from other programs change.

## Compatibility

- Existing fields, methods, and options are unchanged. Only `ccw_rotation` of these texts
  changes, by half a turn.

## Verification

- Made-up boards and parts with leaders, radii, aligned and orthogonal dimensions at ten angles on
  both sides, compared with the Gerber files of KiCad 10: every text covers the same place. Before,
  half of the texts in parts were wrong.
- 347 local boards, read only: all have the same rows as before.
