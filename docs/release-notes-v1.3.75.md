# kicad-toolkit 1.3.75

The title block names the sheet, its path, and its page as KiCad does.

- A root sheet with a name in the project, such as "Root", showed this name as its path. It is `/`.
- Every sheet below the root showed page 1 and the path `/`. It now has its own page and a path such as
  `/Power/Regulator/`. This holds for the standard drawing sheet and for templates with `${#}`,
  `${SHEETPATH}`, and `${SHEETNAME}`.
- The number of sheets is counted along the sheets of the project. Before, it came from a list in the
  project file, which older projects do not have and which can be out of date. The list is still used
  for what lies below a missing file.
- Pages come from the sheet symbols, and from the root schematic in files before KiCad 7. Sheets
  without a page follow the numbered ones from left to right.
- A file that several sheets use is one document. Its title block is that of the lowest page.

## Checked

- 211 sheets of 59 projects: KiCad 10.0.1 prints the same page, count, path, and name for 209 of them.
  Before, it was 23. The other two are part of a second project in a folder of their own and show its
  values.
- 61 of 63 made-up sheets with missing pages, missing files, files used twice, and old formats are
  like those of KiCad. The other two belong to a project with several top-level sheets, of which the
  command line of KiCad prints only the first.
- The time to load these 59 projects is unchanged. Of a schematic that is not open yet, only the
  nodes for its place in the project are read.

## Compatibility

- Entrypoints and options are unchanged. `titleBlock` has the new field `sheetPath`.
- Renderers no longer take `titleBlock.sheetName` for a path. Models without `sheetPath` show `/`.
