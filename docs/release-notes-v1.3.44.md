# kicad-toolkit 1.3.44

Version 1.3.44 shows holes beside the middle of their pad where KiCad drills them.

## Holes beside the middle of a pad

- `(drill 0.8 (offset 1 0))` moves the copper of a pad, and the hole stays at the place of the
  pad. The board view did the opposite: it left the copper and moved the hole, without turning
  the offset with the pad. Hole and copper were both wrong by the length of the offset.
- Clicks on pads and the bounds of parts and boards follow the copper.
- The same holds for pads of every shape, on both sides, and for pads without a hole, whose
  copper KiCad can move too.

## Compatibility

- Fields, methods, and CircuitJSON rows are unchanged. `x` and `y` of a raw pad are still the
  place of its hole.
- `PcbSvgRenderer` draws pads without an offset exactly as before.

## Verification

- A made-up board with 28 pads of seven shapes, turned, on both sides, with round holes and
  slots, compared with KiCad 10: the middles of holes and copper agree to a thousandth of a
  millimeter. Before, they were wrong by up to 0.54 mm.
