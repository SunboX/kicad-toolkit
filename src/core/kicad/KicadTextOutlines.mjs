// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

const MASK_LAYER = /^[FB]\.Mask$/u
const MIL_PER_MM = 1000 / 25.4

/**
 * Reads the letters that KiCad stores as areas beside a text in an outline
 * font. Such a font need not be there where the board is shown.
 *
 * @typedef {{ x: number, y: number }} Point
 * @typedef {Point[][][]} Letters Connected shapes, each an outer ring and its holes.
 */
export class KicadTextOutlines {
    /**
     * Reads the letters of a text on a solder mask layer, where their exact
     * area opens the mask. Their points are places on the board, also within
     * a footprint. KiCad keeps the letters of an earlier wording until it
     * draws the text again, so they have to belong to the wording shown.
     * @param {Array} node Text node.
     * @param {string} layer Layer of the text.
     * @param {string} value Text that is shown.
     * @returns {{ letterOutlines?: Letters }} Places in millimeters.
     */
    static onBoard(node, layer, value) {
        const stored = MASK_LAYER.test(layer)
            ? SExpressionTree.child(node, 'render_cache')
            : null
        if (!stored || String(stored[1] ?? '') !== value) return {}

        const letterOutlines = SExpressionTree.children(stored, 'polygon')
            .map((polygon) =>
                SExpressionTree.children(polygon, 'pts').map((points) =>
                    SExpressionTree.children(points, 'xy').map((point) => ({
                        x: SExpressionTree.numberValue(point[1], 0),
                        y: SExpressionTree.numberValue(point[2], 0)
                    }))
                )
            )
            .filter(([outer]) => outer?.length > 2)
        return letterOutlines.length ? { letterOutlines } : {}
    }

    /**
     * States the letters of a parsed text in mils, as all places of a board.
     * @param {{ letterOutlines?: Letters }} text Parsed text.
     * @returns {{ letterOutlines?: Letters }}
     */
    static inMils({ letterOutlines }) {
        return KicadTextOutlines.#scaled(
            letterOutlines,
            'letterOutlines',
            MIL_PER_MM
        )
    }

    /**
     * Tells the letters in a row of CircuitJSON, in millimeters.
     * @param {{ letterOutlines?: Letters }} text Text with places in mils.
     * @returns {{ letter_outlines?: Letters }}
     */
    static row({ letterOutlines }) {
        return KicadTextOutlines.#scaled(
            letterOutlines,
            'letter_outlines',
            1 / MIL_PER_MM
        )
    }

    /**
     * Builds a field with scaled letters.
     * @param {Letters | undefined} letters Letters.
     * @param {string} field Name of the field.
     * @param {number} scale Factor.
     * @returns {Record<string, Letters>} Nothing without letters.
     */
    static #scaled(letters, field, scale) {
        if (!letters?.length) return {}
        const round = (value) => Math.round(value * scale * 1e6) / 1e6
        return {
            [field]: letters.map((rings) =>
                rings.map((ring) =>
                    ring.map(({ x, y }) => ({ x: round(x), y: round(y) }))
                )
            )
        }
    }
}

Object.freeze(KicadTextOutlines.prototype)
Object.freeze(KicadTextOutlines)
