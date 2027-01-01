# KiCad Toolkit 1.3.92

Texts in outline fonts on `F.Mask` and `B.Mask` state their letters as
`letter_outlines` in CircuitJSON. KiCad stores these letters beside the text, so
they have their true shape even where the font is not installed. Viewers need
the exact area, because it opens the solder mask.

Letters of an earlier wording and texts on other layers are left out.
