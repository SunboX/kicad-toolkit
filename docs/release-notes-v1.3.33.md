# kicad-toolkit 1.3.33

Version 1.3.33 keeps the copper that footprints draw besides their pads.

## Drawings of footprints on copper

- Lines, arcs, circles, and curves of a footprint on a copper layer become `pcb_trace` rows,
  and filled shapes `pcb_copper_pour` rows. All of them name their part. Until now they were
  dropped, so antennas, net ties, and thermal areas were missing in exports.
- An arc or a circle states its `shape`, so an exported footprint has the arc and not its
  pieces.
- Shapes that lie on a copper layer and on the solder mask at once are read on both layers.
  Until now they were dropped on boards as well.

## Export

- Footprint files contain the arcs, circles, and copper areas of their part, also those of
  parts from other sources.
- On a board, drawings of a footprint stay in their footprint. Copper areas of a part are no
  zones any more, which KiCad would have filled anew.

## Compatibility

- Existing fields, methods, and options are unchanged. Boards with such drawings have more
  rows, and their copper appears in the board view and in 3D.
- Drawings on copper that belong to the board itself are still left out.

## Verification

- 50 made-up shapes on four copper layers, in eight parts on both sides of a made-up board,
  cover the same area as in KiCad 10, to a thousandth.
- The same shapes come back from a whole board exported to KiCad, on the same layers and
  without further tracks or zones.
