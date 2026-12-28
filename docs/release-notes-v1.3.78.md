# kicad-toolkit 1.3.78

Slots of parts are no longer taken for boards, and slots across an edge leave nothing beside the board.

- A slot of a part beside the board, within a cutout, or in a file without an edge was shown as a
  board of its own. As in KiCad, one outline around all pads of a part is a board, while several
  outlines or one with a pad beside it are holes.
- Such holes no longer count for the size of the board.
- A file whose edge consists of nothing but such holes gets a board around everything with the holes
  in it. A single outline is still taken as the board.
- In 2D, a slot across two boards filled the gap between them, and one across the edge filled the part
  outside. Cutouts that cross each other left an island. These places are empty now.

## Checked

- 228 random made-up boards on a fixed grid of points against KiCad 10.0.1: 177 are right in 2D, before
  it was 50. In the other 51, shapes cross each other. KiCad cuts a shape across an edge out or adds it
  to the board, depending on its side; here it is always cut out.
- 386 other boards: the edge changes in one of them, which has slots of parts only.
- A board with 400 slots and an edge of 1,500 pieces opens and is drawn in 0.2 s instead of 1 s.

## Compatibility

- Entrypoints and options are unchanged. Entries of `kicadBoard.outlines` can have the new field `holeOf`.
- The path of `.pcb-board` can have more parts than the edge has contours.
