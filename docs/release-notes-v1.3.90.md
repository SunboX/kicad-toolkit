# KiCad Toolkit 1.3.90

- Boards and footprint files with teardrops from KiCad 9.0.0-rc2 and 9.0.0-rc3 open again.
  These builds left out the parenthesis in front of `filter_ratio`. KiCad itself reads such
  files, and now the toolkit does too. Before, it stopped with "Unexpected closing
  parenthesis".
- Nothing else changes.
