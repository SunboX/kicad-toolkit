# KiCad Toolkit 1.3.80

- Prepared boards keep the file's thickness, original pad owner indices and
  consistent board coordinates even when footprints are omitted.
- Fabrication outlines locate fallback packages and describe pin grids.
  A model anchored on the first pin retains its original placement.
- Parts marked as unpopulated stay off the assembly. Their pads remain visible.
  Native scenes and CircuitJSON carry the same population information.
