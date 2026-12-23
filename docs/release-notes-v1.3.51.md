# kicad-toolkit 1.3.51

Copper on inner layers keeps its size and its place.

## Pads on inner layers

- Surface pads on inner layers have their real size, shape, and corners in CircuitJSON. A pad of
  4 x 2 mm on `In1.Cu` was a pad of 0.1016 x 0.0508 mm.
- They no longer state anything about solder mask, since there is none inside of a board.

## Boards with more than ten copper layers

- CircuitJSON names eight inner layers, KiCad thirty. Zones, tracks, and other copper from `In9.Cu`
  on were taken for copper on the top, and a board with pads on these layers did not open at all.
- Deeper layers now share the last name, `inner8`. Rows, points of a route, vias, ports, and
  keepouts on them state the exact KiCad layer as `source_layer` or `source_layers`.
- The exporter reads these fields, so every layer comes back to its own place.
- A pad on an inner layer that states no `source_layers` is exported to that layer. It went to
  `F.Cu`.

## Compatibility

- Rows on layers down to `In8.Cu` keep their names. Pads there have another size, shape, and
  mask statement.
- `source_layer` and `source_layers` are additions on rows of deeper layers.

## Verification

- The new tests fail without the changes.
- Made-up boards with 4, 12, and 32 layers and with a pad, a zone, a track, an arc, a text, and
  drawings on each: KiCad 10 opens the exported boards, and layers, pad sizes, and nets are those of
  the first file. Arcs come back as straight pieces, as before.
