// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const DEFAULT_WIDTH = 0.15
// KiCad draws a width of zero as its default width, and no line below zero.
const NO_LINE_WIDTH = -0.0001
// Boxes and circles use the same field for their size.
const TYPES_WITH_LINE_WIDTH = new Set([
    'schematic_line',
    'schematic_path',
    'schematic_arc'
])

/**
 * Builds the stroke and fill nodes of exported KiCad schematic graphics.
 */
export class CircuitJsonKicadProjectSchematicStyle {
    /**
     * Builds a stroke node. A shape with a width of zero has no line in
     * CircuitJSON, only a line row is drawn in any case.
     * @param {object} element Graphic element.
     * @returns {Array}
     */
    static strokeNode(element) {
        const width = Utils.number(
            element.stroke_width ??
                element.line_width ??
                element.strokeWidth ??
                element.thickness ??
                (TYPES_WITH_LINE_WIDTH.has(element.type)
                    ? element.width
                    : undefined),
            DEFAULT_WIDTH
        )
        const hasLine = width > 0 || element.type === 'schematic_line'
        return [
            'stroke',
            ['width', hasLine ? width : NO_LINE_WIDTH],
            ['type', 'default']
        ]
    }

    /**
     * Builds a fill node.
     * @param {object} element Graphic element.
     * @returns {Array}
     */
    static fillNode(element) {
        return ['fill', ['type', element.is_filled ? 'background' : 'none']]
    }
}
