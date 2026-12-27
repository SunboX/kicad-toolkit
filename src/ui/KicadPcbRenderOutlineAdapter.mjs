import { KicadBoardEdge } from '../core/kicad/KicadBoardEdge.mjs'

/**
 * Snaps near-matching KiCad Edge.Cuts endpoints for the SVG renderer.
 */
export class KicadPcbRenderOutlineAdapter {
    /**
     * Returns a KiCad document model with renderer-connectable outlines. The
     * shapes of a contour follow each other, and what does not cut the board
     * comes last.
     * @param {object} documentModel KiCad document model.
     * @returns {object}
     */
    static apply(documentModel) {
        const kicadBoard = documentModel?.pcb?.kicadBoard
        const outlines = Array.isArray(kicadBoard?.outlines)
            ? kicadBoard.outlines
            : []
        const contours = KicadBoardEdge.contours(outlines)
        if (!contours.length) return documentModel

        return {
            ...documentModel,
            pcb: {
                ...documentModel.pcb,
                kicadBoard: {
                    ...kicadBoard,
                    outlines: [
                        ...contours.flatMap(({ shapes }) => shapes),
                        ...outlines.filter(
                            (outline) => !KicadBoardEdge.isCut(outline)
                        )
                    ]
                }
            }
        }
    }
}
