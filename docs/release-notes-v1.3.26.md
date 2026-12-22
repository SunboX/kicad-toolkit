# kicad-toolkit 1.3.26

Exported footprints open with holes that have no copper, and keep round shapes, further
user layers, and copper lines.

## Footprints of parts, projects, and libraries

- A plated hole whose pad has the size zero gets the size of its drill. KiCad refused the
  footprint before, and with it the whole library it lay in. Pads that have neither copper
  nor a hole are left out. `SelectedPartKicadExportAdapter` does the same.
- Rectangles with a `corner_radius` and `pcb_silkscreen_pill` keep their round corners.
  They became rectangles with sharp corners, or were missing. A shape with round ends is a
  circle or a line of its width, as KiCad itself draws round pads on layers without copper.
- Shapes with `is_filled` are filled, also without `fill`.
- Drawings on `User.10` to `User.45` stay there. They were moved to the fabrication layer.
- The copper lines of a `pcb_trace` with a `pcb_component_id` come with the footprint.

## Compatibility

- Boards that use a layer above `User.9` state the file format of KiCad 9, which brought
  these layers. KiCad 8 does not open them. All other boards keep the format of KiCad 8, and
  so do footprint files.
- Methods and options are unchanged.

## Verification

- Tests with made-up parts cover each point.
- `kicad-cli` 10 opened 904 exported footprints of 102 local Altium boards in libraries of
  50 files: all 19 libraries, 18 before. 893 of 901 compared parts have the same drawing as
  in the import of KiCad, 800 before.
- 54 exported boards with such layers opened as well.
