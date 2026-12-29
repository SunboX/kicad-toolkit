# KiCad Toolkit 1.3.86

The CircuitJSON output now keeps the net of a KiCad via even when no track
ends there. This lets viewers find stitching vias when highlighting a net.
The `source_net_id` on a via points to the same net as its pads and tracks.
Vias without a net stay unassigned.
