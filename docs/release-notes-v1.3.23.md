# kicad-toolkit 1.3.23

Version 1.3.23 states the unit of VRML models.

## Units of 3D models

- VRML files (`.wrl`) state no unit, and KiCad counts them in tenths of an inch.
  The `cad_component` rows of a board now say so: their
  `model_unit_to_mm_scale_factor` is 2.54 instead of 1. Viewers that follow the
  field show the models in the size that KiCad gives them.
- Rows of all other formats still state 1.

## Way to KiCad

- A model of a CircuitJSON board that states only
  `model_unit_to_mm_scale_factor` gets the scale that KiCad needs for the same
  size. For VRML files that is the factor divided by 2.54.
- A `model_scale` with a value for each axis is a scale of KiCad and is written as
  it is. Boards of KiCad keep their scales on the way to CircuitJSON and back.

[Circuit JSON model format](model-format.md#pcb-3d-model-placement) describes the
fields.

## Compatibility

- Fields, methods, and options are unchanged. The native 3D scene had the unit of
  VRML files already and stays as it is.
- `pcb-scene3d-viewer` shows these rows in the right size since 1.3.19. Earlier
  versions show VRML models too small with both values.

## Verification

- Tests with made-up boards cover the rows, the way to KiCad, and the way back.
- The unit was measured on 60 pairs of VRML and STEP models of the same package
  from KiCad's library: 2.54 mm in the median. On a made-up board, `kicad-cli` 10
  gives the VRML and the STEP model of one body the same size and place.
