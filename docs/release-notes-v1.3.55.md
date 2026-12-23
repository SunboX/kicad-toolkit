# kicad-toolkit 1.3.55

Exported pads and vias keep their exact copper layers.

## Vias

- Vias that end inside of the board are written as `blind`. Without this word KiCad let all of them
  go through the whole board.
- A via of a CircuitJSON file that lists every layer in between, such as `top`, `inner1`, `inner2`,
  and `bottom`, is written with the two outer ones of them. KiCad did not open a board with a via on
  more or less than two layers. A via that names a single layer goes through the board.
- A route that names only a part of the layers of a via no longer adds a second one at its place.

## Pads

- A pad on `inner8` that states a deeper layer as `source_layer`, as the rows of `altium-toolkit` do
  from 1.4.90 on, is exported to that layer. It went to `In8.Cu`.

## Verification

- The new tests fail without the changes.
- Made-up Altium boards with 10, 12, and 32 copper layers and with planes between them: the layers of
  pads, tracks, vias, arcs, areas, and keepouts are the same in the exported board and in KiCad's own
  import of the Altium file.
