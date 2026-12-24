# kicad-toolkit 1.3.63

Boards are read in about two thirds of the time, viewers can show one document before all others are
ready, and drawings can have half as many elements.

## Reading

- Two large boards took 440 instead of 663 and 575 instead of 820 milliseconds to read.
- The model for viewers (`kicad.view-model`) leaves out the edges of filled areas in `pcb.polygons`,
  since `pcb.kicadBoard.drawings` holds the same ones. The message with a board of 67 MB went down
  from 325 to 91 MB.
- `ProjectLoader.load()` and `loadAsync()` take a `firstDocument` option. The chosen file is read
  before all others, and its native model is handed over as soon as it is complete, after about half
  of the time. For a board the names that its nets will have in the document come along.

## Drawings

- `KicadPlainSvgRenderer.renderPcb()` takes `joinTracks: true`. Neighboring tracks and lines of the
  silkscreen that share their look, layer, net, and part then share one element, up to 16 of them.
- Every line of a text on a board is one element now. Until now each stroke of a letter was one.

## Compatibility

- CircuitJSON rows, documents, and complete native models are the same as in 1.3.62, and drawings
  look the same.
- A program that takes the view model and reads `segments` or `contours` of filled areas needs
  `kicad.native-model` for that. `$meta.omitted` names the missing parts.
