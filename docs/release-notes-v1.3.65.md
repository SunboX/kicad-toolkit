# kicad-toolkit 1.3.65

A page can fade or hide everything of the parts on one side, or everything on the silkscreen.

- Drawings of boards state the side of its part on every object, as `data-component-side="top"` or
  `"bottom"`: pads and their drills, drawings, texts, areas, and openings of the solder mask. Copper
  and drills of parts on the other side state it too.
- Objects beside the copper state what their layer is for, as `data-layer-role`: `silkscreen`,
  `solder-mask`, and so on. Until now every drawing beside the copper only had the class
  `pcb-drawing--silk`, also those on the solder mask.
- Only the outermost element of an object carries these attributes, so a rule for them never fades an
  element twice.

## Compatibility

- Nothing looks different without rules for the new attributes.
- The markup of a large board grows by about 4 percent. Drawing it takes about as long as before.
