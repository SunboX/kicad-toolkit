# kicad-toolkit 1.3.79

A board that stands in for a missing edge has the same size in all views.

- When the edge of a file surrounds nothing, a rectangle around everything stands in for the board. The
  drawing left 4 mm of room around it, but the model, 3D, and exports had none. Slots and pads at the
  border were cut off there. All of them have the room now.
- The stated size of such a file grows by 8 mm in both directions, as it is drawn. An empty file states
  9 x 9 mm instead of 1 x 1 mm.
- Shapes on `Edge.Cuts` without any area no longer count as further boards in `pcb.boardPieces`.

## Checked

- 386 boards: all drawings are the same byte for byte. The outline changes in 57 files without a usable
  edge. In four others only a shape without area is gone.

## Compatibility

- Entrypoints and options are unchanged. `kicadBoard.bounds` is as before.
