# kicad-toolkit 1.3.69

Shapes that a board or a footprint draws on copper state what they are.

- In drawings they carry the attribute `data-pcb-objects`: lines, arcs, dimensions, targets, and
  shapes without a filling state `tracks`, filled shapes and the bars of barcodes state `zones`.
  Until now nothing but their class told them apart from drawings on other layers, so a page that
  hides all tracks or all areas left them standing. Their colors have always followed the same rule.
- In CircuitJSON the line around a filled shape names its area as `pcb_copper_pour_id`. Both are one
  shape, so they are hidden together.

## Compatibility

- Nothing looks different without rules for the new attribute, which only shapes on copper have.
- Rows and exported files are otherwise unchanged.
- `circuitjson-toolkit` reads both since 1.4.33. Older versions ignore them.
