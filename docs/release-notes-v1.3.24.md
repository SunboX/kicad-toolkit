# kicad-toolkit 1.3.24

Version 1.3.24 no longer makes up numbers for pads on the way to KiCad, and keeps
those of KiCad files that look alike apart.

## Pads without a number

- A pad whose rows say nothing about its pin has no number in the exported board
  and footprint. It used to get a running one, which could be the number of another
  pad, so that both seemed to belong to one pin. KiCad allows pads without a
  number. They keep their net and come back without a number.
- An empty list `port_hints` on a `source_port` says that the pin has no number, as
  it already did on a pad. The symbol of a part that no sheet draws leaves such
  pins out, since no pin can reach a pad without a number.

## Pins and their pads

- A pad can name a `source_port` that says nothing about its number. The symbol
  then had a number that its pad did not have. Both share one now: the number that
  the pad or the `schematic_port` states, or else one that is free in the part.
- `SelectedPartKicadExportAdapter` makes up no numbers either, neither for pads nor
  for pins, and keeps the number `0`.

## Pads of KiCad files

- Numbers such as `+1`, `-1`, `01`, or `1E2` were read as values, so that a part with
  the pads `1` and `-1` came back with one number for both. A `pin_number` stands
  only for numbers that it gives back, such as `7` or `1.5`. All others stay the text
  that the file states, as the first of the `port_hints`.
- Pads of a part whose numbers differ only in case or punctuation have a
  `source_port` of their own. They shared one, although they can be on different
  nets.
- Files up to KiCad 5 write pad numbers without quotes. `+1` lost its sign there, and
  the pad `0` its number.

[Model format](model-format.md#pads-of-a-board) describes the rules.

## Compatibility

- Exports of pads that name no pin change from `1`, `2`, … to an empty number.
  Sources that know the numbers state them as `port_hints` or by a `source_port`.
- Rows of KiCad files change only for the pads and pins above: `pin_number` is absent
  for `01` and the like, the name of the port is `01` instead of `pin1`, and the
  second of two numbers that look alike gets another `source_port_id`.
- Methods and options are unchanged.

## Verification

- Tests with made-up parts and boards cover empty and missing lists of names, pads
  beside named ones, shared names, the number `0`, numbers that look alike, and
  files with and without quotes.
- `kicad-cli` 10 opens the board, the sheet, the symbols, and the footprints of a
  made-up project with such pads. It reads the pad numbers of an early file the same
  way.
- On 343 KiCad boards, all 38,965 numbered pads have the same number after the way
  there and back. 29 of them had another one before. Files of 330 boards are
  unchanged, and the 13 others hold such pads.
- On 92 Altium boards, the names of all pads agree with those of KiCad's own import.
