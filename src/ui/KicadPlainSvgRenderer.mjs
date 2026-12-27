// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { renderPcbDrawing } from './PcbSvgRenderer.mjs'
import { renderSchematicDrawing } from './SchematicSvgRenderer.mjs'

/**
 * Draws boards and sheets for hosts that only show them. The markup is that of
 * `PcbSvgRenderer` and `SchematicSvgRenderer` without the `<metadata>`
 * elements, which state its contents once more for programs.
 */
export class KicadPlainSvgRenderer {
    /**
     * Renders one board.
     * @param {object | null} board Board or document model.
     * @param {{ side?: 'front' | 'back', includeOppositeCopper?: boolean, joinTracks?: boolean }} [options] Options of `PcbSvgRenderer.render()`, and whether neighboring tracks and lines that share their look, layer, net, and part become one element without a key.
     * @returns {string} SVG markup.
     */
    static renderPcb(board, options = {}) {
        return renderPcbDrawing(board, options, false)
    }

    /**
     * Renders one sheet.
     * @param {object | null} documentModel Document model.
     * @param {import('./SchematicSvgRenderer.mjs').SchematicRenderOptions} [options] Project variables and drawing sheet selection.
     * @returns {string} SVG markup.
     */
    static renderSchematic(documentModel, options = {}) {
        const { projectParameters, ...layout } = options
        return renderSchematicDrawing(
            documentModel,
            projectParameters,
            false,
            layout
        )
    }
}
