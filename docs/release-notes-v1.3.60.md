# kicad-toolkit 1.3.60

Boards and sheets open and are drawn faster, and hosts can leave out what they do not need.

## Opening

- Reading a file takes about 45 percent less time. Large boards gained most: a board of 9 MB is read
  in 1.9 instead of 3.4 seconds.
- The new extension id `kicad.view-model` keeps the native model without the reports about the
  document. They are not built then. See [Retained native model](api.md#retained-native-model).
- The new option `transferResult: true` leaves the native data open for hosts that parse in a worker
  of their own and send the result on. The receiver seals it.

## Drawing

- The numbers and texts of the markup are written with less work. Drawings take about a fifth less
  time.
- The new `KicadPlainSvgRenderer` of `kicad-toolkit/extensions` writes the drawings of
  `PcbSvgRenderer` and `SchematicSvgRenderer` without the `<metadata>` elements, which only programs
  read. Its methods `renderPcb()` and `renderSchematic()` take the same options. They take about a
  third less time than the renderers of 1.3.58, and the markup of large sheets is about a fifth
  smaller.

## Compatibility

- Existing fields, methods, and options are unchanged. Without the new options, documents have the
  same content as before, and `PcbSvgRenderer` and `SchematicSvgRenderer` write the same drawings
  with their metadata.
- Plain drawings have all other elements and their `data-*` attributes.

## Verification

- 33 boards, sheets, and symbol libraries of open-source projects and six further files, read only,
  give the same documents as in 1.3.58: the same values in the same order, and the same objects in
  several places.
- The drawings of three local boards, from both sides, and of three sheets, read only, are the same
  as in 1.3.58, character by character. The plain ones lack nothing but the metadata.
