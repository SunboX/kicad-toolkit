# kicad-toolkit 1.3.3

Version 1.3.3 completes native SVG opposite-copper context by rendering
copper-bearing pads together with routed copper on the opposite board face.

## Complete copper context

- `includeOppositeCopper: true` now includes opposite-side SMD copper pads as
  well as segments, arcs, and other routed copper drawings.
- Strict front and back renders remain side-specific when the option is absent
  or false.
- Through-hole pads remain visible on both sides without duplication.
- Pad shapes, rotations, drills, net metadata, footprint ownership, and the
  existing bottom-view mirror transform are unchanged.
- Opposite-side mask-only, paste-only, silkscreen, fabrication, and courtyard
  artwork remains excluded.

## Compatibility

- Parser options, document envelopes, native extension fields, and renderer
  method signatures are unchanged.
- The behavior is driven only by authored pad side and copper-layer metadata;
  there are no file-, footprint-, or component-specific rules.

## Verification

- A source-neutral two-layer board regression covers front and back SMD pads,
  a through-hole pad, routed copper, strict side rendering, and requested
  opposite-copper rendering.
- The complete package suite, formatting check, and npm package dry run are
  release gates.
