# kicad-toolkit 1.3.14

Version 1.3.14 turns the preview of a symbol library the right way up and fills
its shapes as KiCad does. Every preview used to be mirrored: what KiCad draws at
the top of a symbol stood at the bottom.

## Direction of symbol library previews

- A symbol library counts `y` upwards, while a sheet and the renderer of Circuit
  JSON count it downwards. The preview handed the coordinates of the library on
  unchanged. Pins, shapes, arcs, curves, and texts now have the direction of a
  sheet.
- Texts that KiCad turns by 90 degrees read upwards, not downwards.
- `side_of_component` and `facing_direction` name the same sides as before, and
  they now fit the place of the port.
- The rows of a large library run from top to bottom. The first symbol was in
  the lowest row.
- The way back to KiCad keeps symbols upright. They came back mirrored. Their
  origin still moves to the middle of the symbol.

## Fills and lines of symbol library previews

- A shape without a fill stays empty. Rectangles, circles, and arcs without one
  counted as filled.
- `outline` fills a shape with the color of its line, and `color` with its own
  color. Both had the color of the symbol body.
- The hatches of KiCad 10 stay empty, because KiCad does not hatch symbols.
- Filled arcs are filled, up to the center of the arc as in KiCad.
- The line of a filled polyline or curve stays open. It ran around the area.
- A shape that KiCad stores without a line has none. It had a line of the
  default width.
- Areas in line color lie above other areas.
- Lines have the color that the library gives them. All others now state the ink
  that sheets have in Circuit JSON, because an `outline` area has to name the
  same color. The app used to draw them in its own default color.
- The size of a symbol follows its arcs, not only their three points.

## Compatibility

- Consumers that turned the preview of a symbol library themselves have to stop
  doing so. The native model of a library keeps its coordinates.
- The `stroke` and the `fill` of a library shape gain a `color` where the file
  chose one.
- A filled polyline, arc, or curve gives a `schematic_path` for its area, with
  `stroke_width: 0`, beside the rows of its line. A filled arc is no
  `schematic_arc` any more, because that type has no fill.
- The KiCad export writes shapes without a line with a negative width, as KiCad
  does. A width of zero means the default width there.
- Parser options, document envelopes, and renderer method signatures are
  unchanged. Sheets, boards, and footprint libraries give the same Circuit JSON,
  the same native model, and the same drawing as before.

## Verification

- Tests with made-up symbol libraries cover the direction of every kind of row,
  every fill of KiCad on every shape, lines without a width, the order of areas,
  arcs of a quarter, a half, and three quarters of a circle in both senses, and
  the way back to KiCad.
