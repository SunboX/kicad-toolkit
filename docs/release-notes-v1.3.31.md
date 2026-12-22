# kicad-toolkit 1.3.31

Version 1.3.31 no longer states the library entry of a part as the number of its manufacturer.

## Part numbers

- A part without a manufacturer number has no `manufacturer_part_number`. It held the library
  id of the symbol or the name of the footprint, so placement files listed `Library:R_0603`
  as the number of the manufacturer.
- The library entry is now the `library_reference` of the `source_component`.
- Fields such as `Manufacturer_Part_Number`, `MFR_PN`, `ManufacturerPartNumber`, and
  `Manufacturer1 Part Number` are recognized too. Until now their words had to be parted by
  spaces.
- `Manufacturer #2` names a second manufacturer and `Manufacturer Part Number URL` an
  address. Neither is taken for a number any more.
- An empty field, also one with `~`, does not hide the next one that states a number.

## Compatibility

- Hosts that read the library entry from `manufacturer_part_number` find it in
  `library_reference`. The bill of materials of circuitjson-toolkit 1.4.18 lists it as before.
- Exported KiCad projects are unchanged.
