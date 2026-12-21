# kicad-toolkit 1.3.18

Version 1.3.18 gives a schematic back to KiCad the way it was. The export of a
KiCad project used to return sheets upside down, with slanted wires and without
most of what its symbols draw. Libraries came back without fills, alignment,
fields, and the origin of their symbols.

## Sheets on the way to KiCad

- Sheets stand upright and keep their coordinates. The rows of the toolkits
  count `y` down, those of tscircuit count it up, and the exporter tells them
  apart. [Model Format](model-format.md#direction-and-unit) describes how.
- Symbols keep their drawing, turned and mirrored as they stand on the sheet,
  with the place, direction, and length of their pins. Units of a part stay
  units. Symbols that repeat a reference with its pins are no units, and those
  without a unique reference such as `R?` keep their own fields. Symbols that
  draw only pins or texts do not get a box.
- Wires keep their course and end at the pins. Wires that meet in the middle of
  another one get their junction, and crosses of open pins come back.
- The netlist of KiCad is the one of the rows. Parts of a net that do not touch
  are joined by hidden power symbols with the name of the net.
- Labels keep their kind, shape, and direction. Power symbols come back as
  power symbols with their own drawing.
- Rectangles, circles, arcs, lines, and texts of the page keep their fills,
  colors, line types, and alignment.
- KiCad opens the exported sheets with their symbols and references. The files
  used to miss what KiCad needs to find them.
- Centering a sheet on the page keeps its pins on the grid of KiCad.

## Symbols on the way to KiCad

- Symbols keep their origin. It used to move to the middle of their drawing.
- Pins without a number stay pins of their own without one, and numbers such as
  `A3` stay. Hidden pins stay hidden, also those at a corner of the body.
- Fill colors, line types, alignment, and the length of pins come back, and so
  do footprint, datasheet, description, and own fields of a symbol.
- Symbols whose names differ only in their signs, such as `+3V3` and `3V3`, no
  longer lie on top of each other.

## What the rows state now

- `schematic_component` and `schematic_symbol` carry the fields and settings of
  a KiCad symbol as `metadata.kicad_symbol`, and the components of a preview
  state the `origin` of their symbol.
- `schematic_port` states the shown text of a pin as `display_pin_label` on
  sheets too, and a `source_port` with a cross `do_not_connect`.
- `schematic_net_label` states `label_type`, `label_shape`, and
  `facing_direction`, and the drawing of a power symbol names its label.
- Texts of a sheet have the direction and alignment that KiCad gives them, also
  the fields of turned and mirrored symbols and texts without an alignment.

## Compatibility

- A pin without a number no longer states a `pin_number`. The reader took one
  from the name or the place of the pin in its symbol before, which could be the
  number of another pin. A number that is not numeric is in the `port_hints` of
  the source port.
- The port of a hidden pin on a sheet stands where the pin connects. It stood at
  the body, although a hidden pin draws no line that leads from there.
- Nets whose names differ only in case or punctuation have ids of their own.
  They shared one id, which joined them in every reader of the rows.
- Exported symbols are placed where the rows place them. Hosts that turned `y`
  over themselves to get an upright sheet have to stop doing so.
- Parser and exporter options, document envelopes, and method signatures are
  unchanged. Boards and footprints give the same files as before, except that a
  part keeps a reference such as `REF**` or `5V`, which came back as `REF` and
  `U`, and that round plated holes keep their copper ring. They used to be as
  wide as their drill.

## Not carried over

- Boards keep the direction they had: the rows of this toolkit count `y` down
  there too, while the board exporters read it as counting up.
- Sheet symbols of hierarchical sheets, tables, and images are not exported.
- Rows hold no electrical type of a pin, no width of a wire, and no size of a
  junction, and no fill of an arc on a sheet. Dotted and dash-dotted lines are
  only dashed there.
- Marks of the pins of a library symbol come back as shapes of its body.

## Verification

- Tests with made-up sheets and libraries compare the rows before and after the
  way through KiCad and fail with 1.3.17.
- KiCad 10 opened the exported files, and its drawings and netlists were
  compared with those of the original files.
- The package may have up to 3.25 MB unpacked. Each baseline that the limit
  keeps out is larger than 12 MB.
