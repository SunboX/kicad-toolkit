# kicad-toolkit 1.3.35

Version 1.3.35 exports the texts of Circuit JSON that lie on copper.

## Export

- `pcb_copper_text` rows become texts of their footprint, or of the board if they name no
  part. Until now they were dropped, so texts on the copper of Altium and tscircuit boards
  were missing in exported boards, projects, and footprint files.
- Texts on inner layers go to their inner layer.
- Texts with `is_knockout` keep their filled frame with the letters as holes, on every layer
  and also as the reference or the value of a part. Until now they became plain letters.

## Compatibility

- Existing fields, methods, and options are unchanged. Exports without such texts are the
  same as before.
- Texts on copper that come from a KiCad board keep their row type.

## Verification

- 192 made-up texts on four copper layers, a quarter of them with a filled frame, in six
  parts on both sides of a made-up Altium board, compared with the Altium import of KiCad 10:
  layer, angle, direction, frame, and size are equal, on the whole board and in footprint
  files.
- 65 local Altium boards: 54 exports are the same as before, byte for byte. In the other 11
  only the frames of inverted texts are new. Of those that KiCad's import reads as texts, all
  6 match; it turns the others into text boxes without inversion.

## Known limits

- KiCad's Altium import puts the letters of stroke fonts 12 % of their height lower than the
  export, as Altium counts from the line below the letters. This holds for texts on all
  layers and has not changed.
