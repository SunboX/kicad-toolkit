# kicad-toolkit 1.3.77

Bent tracks of KiCad boards can be clicked.

- `PcbInteractionIndex` only knew straight tracks, so a click on the arc of a track hit nothing or
  whatever lies below it. Arcs are now items of the type `track` with their net, layer, and side.
- They are hit in their full width along their way, also beyond a half circle.
- Arcs that are only drawn on a copper layer are still no tracks.
- Queries skip items whose bounds are elsewhere. With 20,000 straight and
  20,000 bent tracks a query takes 0.4 ms. Before, the straight ones alone took 9 ms.

## Checked

- 31,800 random places on and beside eight arcs: every hit is right. Before, it was wrong at 6,000.
- 19,860 random places on 331 other boards: apart from the arcs, all hits and their order
  are as before.

## Compatibility

- Entrypoints, options, and existing ids and labels are unchanged. Arcs have ids such as
  `board:arc:0` and labels that follow those of the straight tracks.
- The `geometry` of an arc has the kind `compound`, as that of some pads.
