# KiCad Toolkit 1.3.84

- Every placed symbol of a sheet names its own library symbol in
  `metadata.kicad_symbol.libraryReference` of its `schematic_component`.
  Symbols that share a reference share one `source_component`, whose
  `library_reference` is only that of the first symbol.
- Exported sheets stay the same.
