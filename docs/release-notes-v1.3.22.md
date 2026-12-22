# kicad-toolkit 1.3.22

Version 1.3.22 draws the keepouts of KiCad boards.

## Keepouts in the board view

- `PcbSvgRenderer` draws rule areas that forbid something on a copper layer, also
  those inside of footprints. They used to appear only in the CircuitJSON of a
  board.
- An area is one `.pcb-keepout` element, whatever number of layers it covers.
  `data-keepout-layers` lists them, `data-keepout-forbids` what the area forbids,
  and `data-keepout-name` its name.
- Areas lie above the copper and below silkscreen, texts, and pads. Those of the
  other side only are drawn weaker and together with the copper of that side.
- Keepouts are no copper: they have no net and no material, take no pointer
  events, and hit tests do not find them.
- `PcbInteractionLayerModel` lists `keepouts` among the virtual layers.

## Holes

- Rule areas and zones list the holes in their outline as `holes` in
  `pcb.zoneSemantics`, and the drawing leaves them open.

[Native API](native-api.md#renderers) describes the output.

## Compatibility

- Board pictures of the native renderer show keepouts now. Hosts that do not want
  them hide `.pcb-keepout`. Methods and options are unchanged.
- CircuitJSON rows and exports are unchanged.

## Not carried over

- The view box still follows the board, so an area that reaches far beyond the
  edge is cut off at the margin of the picture.
- `pcb_keepout` rows still state no holes, because CircuitJSON has no field for
  them.

## Verification

- Tests with made-up boards cover outlines with arcs and holes, footprints, sides,
  layers, and hit tests.
- The drawing was compared with what KiCad 10 reads from 74 local boards. All 840
  rule areas that forbid something on copper are drawn, 170 of them in footprints,
  with the place, the area, the holes, the layers, and the prohibitions of KiCad.
- The picture shows a made-up board of 2026-12-22, seen from the top: the drawing of
  the toolkit, the export of `kicad-cli` 10, and both on top of each other.
  `kicad-cli` leaves rule areas out, so their outlines were taken from KiCad's own
  board reader and added to the export as lines on a drawing layer.

![Keepouts of a made-up board drawn by the toolkit and by KiCad](images/board-keepouts-v1.3.22.png)
