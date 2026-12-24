# kicad-toolkit 1.3.62

Every unit of a symbol keeps its number and its own fields when it goes back to KiCad.

- A part in several units wrote the fields of its first unit for all of them. Every unit now keeps
  the values of its own fields, also value, footprint, and datasheet.
- A field that only a later unit has was lost, and one of the first unit appeared on all others.
  Fields now stay with the units that have them.
- Every unit keeps its own settings for simulation, bill of materials, board, and assembly.
- Units were numbered in the order of the file, so U1B became U1A when it came first or stood alone.
  They now keep their numbers. Rows of a placed symbol state them as `metadata.kicad_symbol.unit`.
- A symbol with a single unit that shares the reference of a part in several units was counted as one
  of them. It now stays apart.

## Compatibility

- Parts with a single unit are exported as before.
- A unit of a CircuitJSON file that states no fields still has those of its part.
