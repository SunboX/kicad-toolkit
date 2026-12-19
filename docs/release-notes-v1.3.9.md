# kicad-toolkit 1.3.9

Version 1.3.9 makes the wires and shapes of KiCad 6 schematics visible again
and turns the preview of a symbol library into a readable sheet.

## Strokes without a color of their own

- KiCad 6 stores `(color 0 0 0 0)` for every stroke without a chosen color. The
  parser read that as a transparent color, so wires, buses, and the outlines of
  symbols and sheet graphics were drawn invisibly. They use the default color
  of their layer now, exactly like files that leave the color out.
- Chosen colors stay as they are, including partly transparent ones.
- CircuitJSON rows carry the default width instead of the stored width zero.

## Symbol library previews

- Horizontal pins reach their symbol body. They were drawn away from it.
- The symbols of one library lie side by side instead of on top of each other.
  The first symbol keeps its library coordinates.
- `display_pin_label` carries the text KiCad shows at a pin. Hidden names,
  hidden numbers, and the `~` placeholder no longer appear.
- Hidden pins keep their ports, but no pin is drawn for them.
- Hidden properties such as the footprint and the datasheet stay hidden. The
  preview only knew the flag of KiCad 9, not the one KiCad 6 to 8 store in the
  text effects.
- Property texts keep their size and alignment, so they no longer run into the
  symbol beside them.
- `facing_direction` points away from the symbol, so a pin keeps its direction
  on the way back to KiCad.

## Placed symbols

- A property or pin that states `(hide no)` is shown, and so is a property
  whose name or value reads `hide`.

## Compatibility

- Parser options, document envelopes, and renderer method signatures are
  unchanged. Parsed library symbols gain `pinNamesHidden` and
  `pinNumbersHidden`, their properties gain `fontSize`, `hAlign`, and `vAlign`.
- A library with a single symbol keeps the coordinates of all its rows except
  for the inner end of horizontal pins.

## Verification

- Contract tests cover unspecified, black, and partly transparent strokes in
  the native drawing and in CircuitJSON, pins on all four sides, every form of
  the hide flag, the size and alignment of property texts, free space between
  library symbols, and the way of a library symbol through CircuitJSON and back
  to KiCad.
