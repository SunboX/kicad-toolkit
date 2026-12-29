# KiCad Toolkit 1.3.85

- KiCad exports read `metadata.kicad_symbol.symbolName` of every
  `schematic_component`. Symbols that share a reference can thus have names of
  their own. A name on the `source_component` still counts for all of them.
- Where several symbols with a reference show the same unit, the names tell which
  units belong together. Units that complete each other stay one symbol.
- Quotation marks and angle brackets in the names of exported symbols,
  footprints, and libraries become `_`. KiCad refuses the names of symbols that
  hold them, and with them the whole library.
- Exported sheets without such names and characters stay the same.
