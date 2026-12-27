# kicad-toolkit 1.3.73

Rectangles have the round corners that KiCad 10 gives them.

- KiCad 10 states round corners of a rectangle as `(radius …)`. Until now every such rectangle had
  sharp corners: on the silkscreen, on copper, in footprints, and in pads of an own shape, and also
  as the edge or a cutout of a board. The corners are now round in drawings, 3D views, CircuitJSON
  rows, and exports.
- The radius reaches at most to the middle of the shorter side, as in KiCad.
- Dashes and dots run along the straight sides and the round corners, and each of them starts the
  pattern anew. Two corners without a side between them are one half circle.
- In schematics the bodies of symbols have round corners as well, which only rectangles on the sheet
  had before. So do the rectangles of symbol libraries.

## Checked

- 120 made-up boards with 4,080 rectangles on ten layers and 720 pads, in parts at seven angles and
  on both sides: KiCad 10.0.1 gives the same outline within 0.005 mm, and within 0.016 mm in slanted
  parts, which KiCad stores as polygons. Before, about one in eight of the upright ones was right.
- 60 made-up boards with round edges and cutouts: the drawing shows board or none as KiCad does at
  each of 86,902 places. Before, none of these boards was right.
- 171 dashed and dotted rectangles have every dash and dot where KiCad draws it.
- KiCad opens exported boards and schematics and draws the same round corners.
- 219 boards and 254 schematics and symbol libraries without a radius give the same drawings, rows,
  and exports as before.

## Compatibility

- Entrypoints and options are unchanged. A rectangle with round corners has more than four `points`.
- A `schematic_rect` with round corners states them as `corner_radius`. CircuitJSON knows this name
  for rectangles of a board only, so readers without it draw sharp corners as before.
- Exports state no radius, so that KiCad 8 and 9 can open them: a board has lines and arcs, and a
  schematic a closed line.
- KiCad draws nothing where a dashed rectangle is so round that it is a circle. Here it has dashes.
