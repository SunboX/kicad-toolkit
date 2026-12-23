# kicad-toolkit 1.3.58

KiCad boards with very large filled zones can be opened and used.

## Large boards

- Boards whose source model holds more than eight million values were rejected with
  `Canonical extension data is too large.` This version needs circuitjson-toolkit 1.4.26, which
  takes them.
- Clicks and distances ended with `Maximum call stack size exceeded` as soon as a zone had more than
  about 100,000 corners. Every list that grows with the board is now read one entry at a time.
- The outer contour of a zone was stored twice, in `segments` and in `contours`. Both now share one
  list, so large boards take less memory.

## Compatibility

- Models, rows, drawings, and exports have the same content as before.
