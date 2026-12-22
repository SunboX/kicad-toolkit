# kicad-toolkit 1.3.21

Version 1.3.21 reads two things of KiCad boards that used to be lost: parts that
share a reference, and keepouts.

## Parts with the same reference

- Every footprint is a part of its own. Boards repeat references for logos,
  mounting holes, and placeholders, and all of them used to share one id, so
  selections, 3D models, and exports saw a single part with the pads of all.
- Ids of references that occur once are unchanged. Of the parts that share one,
  the first in the file keeps the plain id, and the others add the unique id of
  their footprint.
- A reference that is a number, such as `1`, no longer takes over the pads of
  the footprint at that position.

## Keepouts

- Rule areas that forbid something are `pcb_keepout` rows with their outline,
  layers, name, and what they forbid, also those inside of footprints.
- They come back to KiCad with all of this. The export used to write one layer
  only, and left out what an area allows, where KiCad then forbids tracks and
  vias on its own.
- Footprints that are exported alone keep their keepouts.
- An outline that is one closed arc is a circle. It used to be a line.

[Model Format](model-format.md#keepouts-and-zones-of-a-board) describes the rows.

## Compatibility

- Boards with repeated references have more `source_component`, `source_port`,
  and `pcb_port` ids than before. Readers that count parts by id now count all
  footprints.
- Readers that draw `pcb_keepout` rows show the keepouts of KiCad boards.
- `pcb.zoneSemantics` of the native model also lists the zones of footprints,
  after those of the board. Reports about zones count them.
- Options and method signatures are unchanged.

## Not carried over

- Zones without a fill have no row, because CircuitJSON describes copper that
  exists. Their outlines are in `pcb.zoneSemantics`.
- Rule areas that allow everything, which only carry a name for design rules, and
  rule areas without a copper layer.
- Holes in the outline of a rule area.
- Pads of one footprint that share a number still share their ids.

## Verification

- Tests with made-up boards cover both, there and back, and fail with 1.3.20.
- 349 local boards with 14,207 footprints were compared with what KiCad 10 reads.
  All footprints have ids of their own (13,577 distinct ids before), and the ids
  of all 13,403 footprints with a reference of their own are unchanged. Of the
  672 rule areas of the boards that forbid something on copper, 670 come back
  (none before), and all 170 of the footprints.
