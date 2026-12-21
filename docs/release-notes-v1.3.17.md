# kicad-toolkit 1.3.17

Version 1.3.17 draws the texts inside of symbols, on sheets and in the previews
of symbol libraries. It used to leave them out. The previews also show the marks
of the pins now, and the units of a symbol stand side by side.

## Texts inside of symbols

- A text that belongs to the drawing of a symbol is drawn with the size, pen,
  color, and alignment of the library. So are text boxes with their frames.
- The texts keep their place when a symbol is turned or mirrored, and they stay
  readable as in KiCad: they read to the right or upwards.
- KiCad stores the angle of such a text in tenths of a degree and draws every
  angle but zero upwards.
- Names of fields such as `${VALUE}` are filled in. The reference of a symbol
  with several units carries the letter of the unit, and `${UNIT}` is that
  letter on a sheet. Names that the symbol does not know stay as they are
  written.
- Hidden, private, and empty texts are not drawn. KiCad ignores the hide flag of
  a text box, so its text stays visible.

## Previews of symbol libraries

- Every unit of a symbol is a `schematic_component` of its own, as on sheets
  since 1.3.11. The units stand side by side, and their references read `UA` and
  `UB` as in KiCad. All units used to lie on top of each other.
- Only the first body style is drawn. The second one lay on top of it.
- The marks of the pins have the size and the place that KiCad gives them: the
  circle of an inverted pin, the wedge of a clock, the slope of an active low
  pin, and the cross of a pin that is not connected.

## Units and body styles

- A symbol that stands on a sheet in its second body style shows that style. It
  used to show the first one as well.
- Pins, shapes, and texts of a library symbol state their `unit` and their body
  style as `convert`. Zero stands for all of them.

## Compatibility

- Hosts that expect one `schematic_component` for each symbol of a library get
  one for each unit now. All units of a symbol share its `source_component` and
  its `schematic_symbol`.
- The first unit keeps the ids that it had. Rows that a later unit repeats add
  their unit, such as `_unit_2`.
- A pin that both body styles draw is one `source_port`, no longer two with the
  same id. A pin that only the second body style has keeps its `source_port`,
  but it has no `schematic_port`.
- The line of an inverted pin starts at its circle and no longer at the body.
- `schematic.texts` holds the texts of symbols behind all others, with
  `sourceType: 'symbol_text'` and the `ownerIndex` of their symbol. They have no
  `propertyName`, because they are no fields.
- Parser options, document envelopes, and renderer method signatures are
  unchanged. Apart from the points above, sheets give the same drawing as
  before.

## Verification

- Tests with made-up sheets and libraries cover all of these points and fail
  with 1.3.16.
- Places, sizes, and marks were compared with the export of KiCad 10 for every
  rotation and mirror axis of a symbol, for every mark on every side of a body,
  and for symbols with several units and body styles.
