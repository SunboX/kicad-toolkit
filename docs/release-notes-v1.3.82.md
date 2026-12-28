# kicad-toolkit 1.3.82

Symbols that share a reference stay parts of their own in exports.

- Several symbols with one unit can have the same reference, such as three different symbols named
  `U9`. The export made one part with several units of them, so KiCad showed `U9A`, `U9B`, and `U9C`.
  Now it shows `U9` three times, each with its own symbol, fields, and pins.
- Rows of placed symbols state in `metadata.kicad_symbol.unitCount` how many units the symbol has.
  Symbols that differ in this number are no units of one part.
- Units of real parts keep their numbers and fields. Rows without `unitCount`, such as those of older
  files, are read as before.

## Checked

- 497 different sheets: only the two with this fault give another file. Six symbols had a wrong
  letter there, and none has one now.
- Letters, pins, and nets of made-up sheets agree with KiCad 10, also after opening the export again.

## Compatibility

- Entrypoints and options are unchanged. 1.3.81 was not published.
