# kicad-toolkit 1.3.11

Version 1.3.11 describes every placed symbol of a schematic on its own. The
units of one part stand where they are drawn, pins name the unit that draws
them and the length of their line, and hierarchical sheets keep their name,
their file, and the width of their outline.

## Placed symbols

- Every placed symbol is a `schematic_component` of its own, also every unit
  of a part in several units. The units of a part shared one id, so a reader
  found one of them only, and the part had a `source_component` for every
  unit.
- The units of one part share one `source_component`.
- The first placed symbol of a part keeps its id. Every later one adds its
  KiCad uuid to it. Parts in one unit keep their ids.
- The graphics of a unit name the unit that draws them.

## Pins

- Every `schematic_port` names the `schematic_component_id` of the unit that
  draws its pin.
- A drawn pin states its `pin_length`. Its `center` stays at the body, and
  the line of the pin runs `pin_length` in its `facing_direction` to the
  point where KiCad connects wires. Hidden pins and pins without length state
  none.

## Hierarchical sheets

- A sheet takes its name and its file from the fields `Sheetname` and
  `Sheetfile`, as current KiCad files write them, and from `Sheet name` and
  `Sheet file`, as older files write them. Like KiCad, the toolkit reads them
  in any letter case. Sheets of current files were named `Sheet 1` and so on,
  and their file was missing.
- In a KiCad project, the sheet that such a sheet symbol places stands below
  its parent, with a page number such as `1.1`. It was listed as a page of its
  own beside the root sheet.
- `schematic_sheet_symbol.stroke_width` is the width of the outline. It was
  the width of the box, so a sheet 40 mm wide had a stroke 40 mm wide. Native
  sheet symbols gain `lineWidth`.

## KiCad export

- The symbol of a part keeps the artwork of all of its units, as it did when
  the units shared one id.

## Compatibility

- Parser options, document envelopes, and renderer method signatures are
  unchanged.
- The ids of the second and every later unit of a part change: they add the
  KiCad uuid of the unit. The first unit of every part and every part in one
  unit keep their ids.
- A part in several units has one `source_component` instead of one for
  every unit. The conformance report no longer counts its units as duplicate
  components.
- `schematic_port` gains `schematic_component_id` and `pin_length`. Readers
  that do not know them see the same ports as before.
- Renderers of Circuit JSON draw the outline of a hierarchical sheet with its
  own width, label it with its name, and find every unit of a part as a
  component of its own. The native SVG renderer shows the right sheet names
  and draws everything else as before.

## Verification

- Tests with a made-up sheet cover a part in two units, a part in one unit
  with a drawn pin, a hidden pin, and a pin without length, and three
  hierarchical sheets that write their fields in current, older, and other
  letter case, in the native model, in Circuit JSON, in the native SVG, and in
  the KiCad export. A made-up project with the current field names checks the
  page of its child sheet. These tests fail with 1.3.10, except the export
  test, which fails when the export misses the artwork of later units.
