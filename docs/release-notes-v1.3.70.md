# kicad-toolkit 1.3.70

Drawings show the board as it is cut: with its slots, holes, and own shape.

- Until now a drawing followed the edge only when all of its lines and arcs formed one closed
  contour. A board with a slot of lines and arcs became a rectangle, and so did a round board. Round
  holes were missing. The board is now one path of all contours, which leaves cutouts empty, also
  those that footprints bring along. Boards within a cutout and boards side by side are part of it.
- Gaps in the edge and loose lines on its layer no longer turn the board into a rectangle in
  drawings or into half a board in 3D views and exports. An edge that is drawn twice, for example by
  the board and by a footprint, is no cutout of itself.
- Cutouts with curves follow the curve in 3D views and exports, not its control points.
- The stated size of a board counts long arcs and curves as far as they reach. A round board with a
  flat side was stated too small, and drawings cut it off.
- `PcbScene3dBuilder` keeps the edge of a board whose cutouts are drawn with other shapes. The only
  closed chain of lines, for example a slot, took its place.

## Checked

- 280 made-up boards with random edges, cutouts, islands, curves, gaps, and slots in footprints,
  the 18 board templates of KiCad 10.0.1, and four public boards: at each of more than 400,000
  places the drawing shows board or none as KiCad does, and the size is the same. Before, 54 of
  these 302 boards were drawn right.
- Boards with one contour of lines and arcs give the same drawing as before, and all real boards the
  same outline for 3D views and exports.
- An edge of 10,000 pieces is joined and drawn in about 0.1 seconds instead of more than one.

## Compatibility

- Entrypoints, options, and the form of the outline are unchanged.
- A drawing always has one element `.pcb-board`. Until now a board with an edge of several polygons
  had one for each.
- 3D views and exports still know one board with cutouts: of boards side by side they take the
  largest.
- Rounded rectangles of KiCad 10 keep square corners, on the edge as on other layers.
