# kicad-toolkit 1.3.66

The edge of a board is read whole when its pieces have tiny gaps between them.

- Pieces of the board edge belong together when their ends are up to 0.01 mm apart. That is the
  limit of KiCad 10. Until now, 0.001 mm between an arc and the next line was enough to lose a notch
  and to report its rest as cutouts.
- Where several ends are that close, a piece goes on with the nearest one.
- Larger gaps stay open.

## Checked

- 150 made-up boards with random edges, cutouts, arcs, and gaps, and the board templates of
  KiCad 10.0.1: area of the board and number and size of the cutouts are those of KiCad.
- Boards without such gaps give exactly the same outline as before.

## Compatibility

- Entrypoints, options, and the form of the outline are unchanged.
