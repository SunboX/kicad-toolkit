# KiCad Toolkit 1.3.91

A KiCad board's physical stackup now supplies the solder mask color in
CircuitJSON and the 3D scene built from it. Palette names and custom RGB
or RGBA values become opaque RGB colors. The front mask takes precedence
if both sides specify a recognized color. When neither side supplies one,
the board leaves the choice of color to the viewer.

The original per-layer values remain available in the native metadata.
