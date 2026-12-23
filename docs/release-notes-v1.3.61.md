# kicad-toolkit 1.3.61

Clicks and moves of the mouse on boards with large filled zones take far less time and memory.

- Each of them measured the distance to every visible zone and copied all corners for it, three times
  and with one more object per edge. The distance is now measured in place. With 1.3 million corners
  on the visible side, a click in the view of ECAD Forge took 190 megabytes and about 200
  milliseconds. It now takes no memory and about 15 milliseconds.

## Compatibility

- Hits and distances are the same as before.
