# kicad-toolkit 1.3.10

Version 1.3.10 connects the pins of a schematic the way KiCad does. Nets name
their power symbols, count every pin, and no longer list power symbols as
parts.

## Schematic nets

- Power symbols name the net they sit on. Wires to `GND` or a supply symbol
  used to be nets without a name, and every power symbol was a net of its own.
- Pins connect to what they touch: to a wire, to a label, to a power symbol,
  and to another pin at the same place. Pins marked as not connected and pins
  of the type `no_connect` stay apart.
- Hidden power input pins of a part join the net of their pin name.
- Labels of one name connect all over the sheet, also when each of them shares
  its wire with another name.
- A net with several names takes the one KiCad prefers: global labels, power
  symbols, local labels, and hierarchical labels, in this order, and the
  alphabet within one kind.
- Power flags name no net.

## Circuit JSON

- Every pin of a part has a port of its own. Pins of one part with the same
  name, such as several `GND` pins, shared one port, so a net missed all of
  them but one.
- Every net has a trace of its own. `USB_D+` and `USB_D-` shared one trace.
- A net label names the net that it sits on.
- A power symbol is a net label and no component. It adds no
  `source_component`, `schematic_component`, `source_port`, or
  `schematic_port`. Its graphics stay on the sheet.

## Parts

- Power symbols take no place in the schematic BOM, in the components of the
  netlist query, and in the components of the project bundle.

## Compatibility

- Parser options, document envelopes, and renderer method signatures are
  unchanged. Native components gain `symbolKind`.
- The `pins` of a native net hold the pins of parts only. The pins of power
  symbols are in `powerPorts`.
- Ports of pins with a unique name and traces of nets with a unique id keep
  their ids. Generated net names such as `UnknownNet3` can change, because
  fewer nets need one.

## Verification

- Contract tests with made-up sheets cover wires, junctions, and crossings,
  pins that meet without a wire, pins marked as not connected, power symbols
  with a visible and a hidden value, power flags, hidden power input pins, and
  the choice between several names, in the native nets and in Circuit JSON.
- The nets of a schematic with its finished board connect the same pins as the
  board.
