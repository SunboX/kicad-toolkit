# kicad-toolkit 1.3.12

Version 1.3.12 reads the files of a ZIP archive one by one, so that a damaged
file no longer costs the others, and recognizes files whose suffix other
programs use as well by how they begin. Both follow the structure of the files
and apply to every project.

## ZIP archives

- A file that is damaged in its archive is reported with an
  `ERR_ARCHIVE_INVALID` diagnostic whose `source` names it. The other documents
  open. A damaged companion only gives a warning, and only when its bytes are
  asked for with `decodeAssets: 'full'`.
- An archive that cannot be read, such as a cut backup below a project, is
  reported under its own name and stays a companion while the other entries
  open. It used to cost the whole project. When nothing opens, the load fails
  with the code of that reason.
- An archive inside an archive stays a closed companion beside documents. An
  archive that holds nothing but further archives still fails with
  `maxArchiveDepth`.
- Where the unpacked copy of an archive lies beside it, the unpacked file is
  used. Hidden files are left out.
- The directory of an archive is read once. Files are found through the checked
  directory, not through a second reader with its own idea of the archive.
- When no document opens, `details.diagnostics` of the error lists every file
  with its reason.

## Suffixes that other programs use as well

- `.net`, `.cmp`, `.lib`, `.dcm`, and `.mod` count as KiCad files when they
  begin like those that the readers understand: an `(export` netlist, an
  S-expression of associations, or the header of a legacy library.
- Circuit simulation models and compiled libraries (`.lib`), netlists of other
  programs (`.net`), and module descriptions (`go.mod`) opened as empty KiCad
  documents or failed as KiCad files. They are companions now, and an archive
  that holds nothing else is no KiCad project.
- `ProjectLoader.supports()` unpacks no more than the first 256 bytes of these
  files, and nothing of the others. It no longer copies its input.

## Compatibility

- Entrypoints, options, and return shapes are unchanged.
  `statistics.failureCount` also counts archives that could not be read.
- `Parser.parse()` fails with `ERR_FORMAT_UNSUPPORTED` for a file with one of
  these suffixes that KiCad did not write. `Parser.supports()` needs its data to
  tell.
- The native parsers of `kicad-toolkit/extensions` are unchanged.

## Verification

- Tests with invented projects cover archives against the same files as a
  folder, every payload type, stored and deflated files, damaged and unreadable
  input, limits, nested and hidden files, unpacked copies, every shared suffix
  with files of KiCad and of other programs, and worker parity.
