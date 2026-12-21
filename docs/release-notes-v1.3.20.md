# kicad-toolkit 1.3.20

Version 1.3.20 gives a board back to KiCad the way it was. The export of a KiCad
project used to return boards upside down, with parts and pads turned the wrong
way, and KiCad could not open most of them.

## Boards on the way to KiCad

- Boards stand upright and keep their coordinates, and so do parts, pads, holes,
  tracks, vias, outlines, drawings, and texts, also those of turned parts and on
  the bottom. The rows of the toolkits count `y` down, those of tscircuit count
  it up, and the software that a document names tells them apart.
  [Model Format](model-format.md#direction-and-unit) describes how.
- KiCad opens the exported boards. The number of copper layers comes from the
  copper of the board and is always even, and hidden texts are written the way
  KiCad reads them.
- Exported files have many lines. KiCad refused large boards that came in one.
- Pads keep their angle, round corners, layers, net, and the hole beside their
  copper. Pads without a number stay without one.
- Reference and value are the fields of the part at the place where they were
  drawn. They used to come back twice.
- 3D models keep their offset, scale, and turn in every direction. Models of
  tscircuit follow the turn and the side of their part.
- Shapes keep their fill and circles, arcs, and polygons their kind. Turned
  rectangles stay turned.
- Filled zones are as large as before. KiCad used to draw a line around them.
- A via that a track and a row of its own describe is drilled once, with its net.
- Pads and drawings that name a part which is not in the document belong to the
  board. They used to be lost.
- Footprints of libraries lie unturned on the top, whatever the board does with
  their part.

## Reading boards

- The outline of a turned free pad (`custom`) on the top turns as in KiCad.
- Pads without a number no longer get a running one, and openings of the paste
  mask are no copper pads.
- Copper that lies beside its hole lies on the correct side of it, and only pads
  that state round corners have them.
- Texts state their height before their width in KiCad files. The two were
  exchanged. Texts on the bottom turn as KiCad draws them.
- Files of KiCad 5 and older: arcs turn about their center, and copper layers
  with names of their own keep their place in the stack.
- Properties without a place, as KiCad 6 and 7 write them, are no drawn texts.
- The native SVG turns pads with that angle too.

## Compatibility

- Hosts that turned `y` over themselves to get an upright footprint have to stop
  doing so, or name no `software_used_string` of a toolkit for their rows.
- `pcb_plated_hole` rows with an offset state the place of the copper, and the
  offset leads to the hole. Readers that draw both show them where KiCad does.
- `num_layers` of a board counts its copper layers instead of all layers.
- Options and method signatures are unchanged.

## Not carried over

- Zones come back as their filled areas, so a zone without a fill is lost, and
  so are keep-outs of KiCad boards.
- Drawings on layers for comments and on user layers, dimensions, groups, and the
  rules of a design have no rows.
- Pads that open only the solder mask are lost, and cut corners come back round.
  Free pads with several shapes keep their first polygon.
- Curved tracks come back as short straight ones, and blind and micro vias as
  ordinary ones between their layers.
- Zones of KiCad 5 files lose the line that belongs to their filled areas.
- Rows and exports have new ids, so texts that name a part by its id find none.
- A board without an outline gets a box around everything on it.
- Parts that share a reference come back as one footprint.

## Verification

- Tests with made-up boards compare every pad before and after the way through
  KiCad and fail with 1.3.19.
- KiCad 10 opened the exported files. Its design rule check gives the same
  numbers for the made-up board as for the original, and its drawing is the same.
- Local boards were compared before and after with what KiCad reads, and boards
  of Altium Designer with the import of KiCad.
