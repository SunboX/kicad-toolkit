# kicad-toolkit 1.3.76

Every board of a KiCad file is a board, not only the largest one.

- A file can hold several boards beside each other, for example the parts of a panel. The largest one
  was the board, and all others counted as cutouts of it. 3D views and exported files left them out.
- Each board now has a `pcb_board` row with its own center, size, and outline. Its cutouts name it in
  `pcb_board_id`.
- A board within a cutout of another one is a board as well.
- A slot across several boards is cut out of each of them. Boards that only share an edge stay apart.
- Exports to KiCad write the edges of all boards.

## Checked

- 155 of 162 made-up boards have the same boards and cutouts as in KiCad 10.0.1, before it was 8. In
  the other seven, outlines overlap or lie on each other, which KiCad mostly reports as a fault.
- 381 of 387 other boards give the same rows as before. The other six hold several boards. Five of
  them are like in KiCad. The sixth has no edge of its own, only cutouts of its parts.
- Boards take the same time to open.

## Compatibility

- Entrypoints and options are unchanged. Native models of files with several boards have the new list
  `pcb.boardPieces`. `pcb.boardOutline.cutouts` no longer holds boards.
- Readers that take the first `pcb_board` row for the whole file get the size of the largest board.
