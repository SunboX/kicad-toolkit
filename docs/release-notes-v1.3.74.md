# kicad-toolkit 1.3.74

Footprints in boards saved by KiCad 10.99 now appear at their actual positions.
The parser used to miss the new `transform` block and stack the parts at the
origin, sometimes far outside the board.

- The parser reads translation, rotation and scale from the footprint. Both
  sides of the board use the same placement rules. The older `at` syntax and
  legacy modules still work.
- Pads, drills, text, drawings and local zone outlines move with their part.
  Pad and text angles stay in board coordinates. A 3D model keeps its own
  offset, rotation and scale.
- Board drawings, CircuitJSON, 3D placements and pick-and-place data all use
  the corrected positions. The public API is unchanged.
