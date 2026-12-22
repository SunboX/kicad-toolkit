# kicad-toolkit 1.3.25

KiCad opens exported footprints whose drawing has an arc.

## Footprint files

- Every exported `.kicad_mod` file states the version of its format, as boards do. KiCad
  takes a file without one for a file of KiCad 5. Arcs stated other points there, so that
  KiCad refused the footprint and with it the whole library it lay in.
- This holds for `CircuitJsonKicadModExporter`, for the footprints in the projects and
  libraries of `CircuitJsonKicadProjectExporter` and `CircuitJsonKicadLibraryExporter`,
  and for `SelectedPartKicadExportAdapter`. Footprints on a board are unchanged, because
  the version of the board counts for them.

## Compatibility

- Exported footprint files have two more lines after their name: `version` and
  `generator`. Methods and options are unchanged.

## Verification

- A test with a made-up part with an arc reads the version in both kinds of files.
- `kicad-cli` 10 opened 904 exported footprints of 102 local Altium boards in libraries of
  50 files. With the drawings of the parts and without the version, 2 of 19 libraries
  opened, with it 18. The last one holds a plated hole without copper, which KiCad
  refused before as well.
