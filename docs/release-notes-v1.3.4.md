# kicad-toolkit 1.3.4

Version 1.3.4 preserves board-oriented KiCad pad aperture angles inside
rotated footprints on both PCB views.

## Correct pad geometry

- Pad positions remain transformed from footprint-local coordinates into the
  board coordinate system.
- Authored pad aperture angles are retained instead of being rotated a second
  time by the containing front footprint.
- Back-footprint mirroring remains unchanged.
- Rectangular, oval, rounded, chamfered, and custom pad faces all consume the
  corrected parser rotation without renderer-specific handling.
- Opposite-side copper context continues to show each pad once on both views.

## Compatibility

- Parser options, document envelopes, native extension fields, and renderer
  method signatures are unchanged.
- The behavior is derived only from KiCad's coordinate conventions; there are
  no file-, footprint-, component-, or angle-specific rules.

## Verification

- A source-neutral rotated-footprint regression verifies the exact stored pad
  angles.
- Existing back-footprint coverage verifies that mirrored geometry is
  preserved.
- The complete package suite, deterministic benchmark contract, formatting
  check, and npm package dry run are release gates.
