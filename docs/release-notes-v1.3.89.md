# KiCad Toolkit 1.3.89

- Components of a board state the symbol that they were placed for as `symbolPath` in the
  native model. References can move to other parts, these identifiers cannot. So an
  application can tell whether a symbol with the same reference is the one of the board.
- Nothing else changes.
