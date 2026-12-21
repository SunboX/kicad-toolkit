# kicad-toolkit 1.3.16

Version 1.3.16 keeps the properties of schematic symbols. A field such as `LCSC`
or `MPN` used to be lost when it was hidden on the sheet.

## Properties of placed symbols

- Every component of the native schematic has a map `properties` with the name
  and the text of each property, hidden or not, as the components of a board
  already have.
- Every unit of a part keeps the properties that the file gives it.
- Private fields are no part data, as in the netlist and the BOM of KiCad. A
  visible one is drawn with its text. Its name was drawn instead.

## Circuit JSON

- `manufacturer_part_number` of a schematic part comes from a property such as
  `MPN` or `Manufacturer Part Number`. Parts without one keep the library id.
- Properties that name a supplier part number are listed as on boards.
- Of the units of one part, the lowest one that fills a property decides.
- The type of a part does not depend on its properties. A driver described as
  `LED driver` stays a `simple_chip`.

## Texts in quotes

- A quoted text stays a text. `"0012345678"` lost its zeros, `"1.0"` was read as
  `1`, and a value or a pad named `"0"` was empty.
- A text that is only a bracket no longer keeps a file from opening.
- This applies to all KiCad files, so boards and libraries keep such texts too.

## Compatibility

- Parser options, document envelopes, and renderer method signatures are
  unchanged.
- Hosts that group parts by `manufacturer_part_number` list parts with the same
  value and different part numbers in rows of their own, as on boards.
- The raw trees of the native model (`kicadAst`, `rawSymbol`, `rawFootprint`,
  `rawLibrary`) and `sheetInstances[].page` hold a string where the file quotes
  a number.

## Verification

- Tests with made-up sheets cover all of these points and fail with 1.3.15.
- Which unit decides and what becomes of private fields was checked against the
  netlist and the BOM export of KiCad 10.
