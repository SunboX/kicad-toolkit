# kicad-toolkit 1.3.19

Version 1.3.19 reads derived symbols of KiCad libraries completely. Such a
symbol names another one of the same file with `(extends "BASE")` and states
only its fields. It used to come without pins and without a drawing, so a
preview showed a small box with its fields.

## Derived symbols

- Pins, shapes, texts, units, body styles, and settings come from the base
  symbol, also over several steps and in any order of the file.
- Fields of the derived symbol replace those of the base together with their
  place and look. As in KiCad, an empty reference, value, footprint, datasheet,
  or description leaves the one of the base, and so do empty keywords and
  footprint filters. Any other field may be empty.
- Previews, source components with their ports, and the exports to KiCad follow.
  An exported derived symbol stands on its own and needs no base.
- `baseName` of a symbol in the native model states which symbol it extends.

## Broken libraries

A base symbol that is not in the file, or base symbols that extend each other in
a circle, give one warning that names the symbols without a drawing. The library
opens, and these symbols keep their fields. KiCad itself refuses to open a
library with a missing base.

## Compatibility

- `rawSymbol` of a derived symbol is the completed symbol without `extends`.
  `rawLibrary` still holds the file as it is.
- Symbols that extend no other one are read as before.
- Options and method signatures are unchanged.

## Differences to KiCad

- The library export of KiCad 10 leaves out the fields that a derived symbol
  takes from its base and fills names such as `${VALUE}` in its drawing with the
  fields of the base. The preview shows the symbol as KiCad places it on a sheet,
  with all of its fields.
- KiCad 10 takes settings such as `in_bom` only from the next base and presumes
  them where that one is derived itself. The toolkit goes on to the symbol that
  states them.

## Not carried over

- Files that a derived symbol embeds itself are not part of its `rawSymbol`.
- Base symbols in other files are not looked up. That concerns unpacked libraries
  in `.kicad_symdir` folders, which hold one symbol in each file.

## Verification

- Tests with made-up libraries fail with 1.3.18.
- KiCad 10 drew the completed symbols with the same page and the same drawing as
  the derived ones.
