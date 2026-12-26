# kicad-toolkit 1.3.68

Areas that KiCad fills on the silkscreen, the solder mask, and other layers beside the copper are
drawings of their layer, no longer copper.

- They look like a polygon drawn on the same layer, and show only from their side of the board.
- They have no net, cannot be selected as copper, and are missing in `pcb.polygons` and in the
  number of zones.
- CircuitJSON holds them as drawings with `source_type: 'zone'`. Until now they were lost there, and
  so in every export. The way back to KiCad writes them as polygons.
- `KicadPcbRegionSemanticsBuilder` calls them `graphic-zone`, and notes on the fill of copper no
  longer mention them.
- In drawings they carry the class `pcb-drawing--zone` in addition.

## Checked

- KiCad 10.0.1 on a made-up board: the area on each of eight layers is the same in the original and
  after the way through CircuitJSON.
- 378 local boards: only the drawings and rows of the seven boards with such areas changed.

## Compatibility

- Entrypoints and options are unchanged. Filled zones on copper are as before.
- Programs that looked for `type: 'zone'` beside the copper find a `polygon` with
  `sourceType: 'zone'`.
