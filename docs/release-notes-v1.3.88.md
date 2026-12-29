# KiCad Toolkit 1.3.88

- Sheets state their identifier as `sheet.id` in the native model, and every place
  where a project shows them as `sheet.uses` with project and path. So an application
  can tell a sheet of the project from a file that was left behind when its sheet
  symbol was deleted.
- Nothing else changes.
