# kicad-toolkit 1.3.27

Version 1.3.27 states the unit of GLB and GLTF models.

## Units of 3D models

- glTF counts in meters. The `cad_component` rows of a board now say so for `.glb`
  and `.gltf` files: their `model_unit_to_mm_scale_factor` is 1000 instead of 1.
  Viewers that follow the field drew these models 1000 times too small.
- Rows of VRML files still state 2.54, and rows of all other formats 1.

## Way to KiCad

- A GLB or GLTF model of a CircuitJSON board that states 1000 as its unit gets the
  scale 1. The scale is the stated unit divided by 1000.
- A `model_scale` with a value for each axis is still written as it is.

[Circuit JSON model format](model-format.md#pcb-3d-model-placement) describes the
fields.

## Compatibility

- Fields, methods, and options are unchanged. The native 3D scene took GLB and GLTF
  files in meters already and stays as it is.
- KiCad itself reads no glTF. A board whose model has a scale of 1000 to make up for
  the wrong unit needs the scale 1 now.
- `pcb-scene3d-viewer` shows these rows in the right size since 1.3.20.

## Verification

- Tests with made-up boards cover the rows, the way to KiCad, and the way back.
