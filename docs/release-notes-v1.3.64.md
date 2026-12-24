# kicad-toolkit 1.3.64

A progress bar can follow the loading time, also while a single large board or sheet is read.

## Progress within a document

- `ProjectLoader.loadAsync()` takes `documentProgress: true`. Its rows then name the step that the
  running file is in (`document`) and state the work of the whole project (`work`).
- The reader of the text, the footprints and symbols, the CircuitJSON elements, and the final check
  tell how far they are, at most every 50 milliseconds.
- The steps count with the time that they usually take, measured with boards and sheets of up to
  70 MB. Files of an archive count with their unpacked size.

## Compatibility

- Documents, native models, and drawings are the same as in 1.3.63. Without the option the rows are
  the same as well.
- `WorkProgress` and `ProjectProgress` of circuitjson-toolkit are part of `kicad-toolkit/parser` and
  `kicad-toolkit/project`, like all common classes.
- The package needs circuitjson-toolkit 1.4.32.
