# KiCad Toolkit 1.3.83

- Stand-in bodies of round parts have their full size. The measurement of the
  fabrication drawing left out circles, arcs, and curves, so an upright
  capacitor of 8 mm became a pole as wide as its plus sign.
- Parts whose fabrication drawing holds nothing but circles or arcs are
  measured as well. Before, their pads set the size.
- Circles, arcs, and curves count as far as their line reaches, along the axes
  of the part, at every turn and on both faces.
