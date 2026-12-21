// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicColor as Color } from './CircuitJsonKicadProjectSchematicColor.mjs'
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
     * @param {(length: number) => number} [toKicad] Turns a length of the rows into millimeters.
     * @returns {Array}
     */
    static strokeNode(element, toKicad = (length) => length) {
        const stated = Utils.number(
            element.stroke_width ??
                element.line_width ??
                element.strokeWidth ??
                element.thickness ??
                (TYPES_WITH_LINE_WIDTH.has(element.type)
                    ? element.width
                    : undefined),
            NaN
        )
        const width = Number.isFinite(stated) ? toKicad(stated) : DEFAULT_WIDTH
        const hasLine = width > 0 || element.type === 'schematic_line'
        const color = Color.node(
            CircuitJsonKicadProjectSchematicStyle.#lineColor(element)
        )
        return [
            'stroke',
            ['width', hasLine ? width : NO_LINE_WIDTH],
            ['type', CircuitJsonKicadProjectSchematicStyle.#lineType(element)],
            ...(color ? [color] : [])
        ]
    }

    /**
     * Builds a fill node. KiCad knows areas in the color of symbol bodies, in
     * the color of their own outline, and in a color of their own.
     * @param {object} element Graphic element.
     * @returns {Array}
     */
    static fillNode(element) {
        const fill = element.fill_color ?? element.fillColor
        if (!element.is_filled || Color.isTransparent(fill)) {
            return ['fill', ['type', 'none']]
        }
        const text = Utils.text(fill)
        if (!text) return ['fill', ['type', 'background']]

        const line = CircuitJsonKicadProjectSchematicStyle.#lineColor(element)
        const color = Color.node(fill)
        if (!color || Color.same(fill, line)) {
            return ['fill', ['type', 'outline']]
        }
        return ['fill', ['type', 'color'], color]
    }

    /**
     * Returns the color of the outline of a shape.
     * @param {object} element Graphic element.
     * @returns {unknown}
     */
    static #lineColor(element) {
        return element.stroke_color ?? element.strokeColor ?? element.color
    }

    /**
     * Resolves the line type. A pattern lists marks and the gaps behind them,
     * and a mark shorter than its gap is a dot.
     * @param {object} element Graphic element.
     * @returns {'default' | 'dash' | 'dot' | 'dash_dot' | 'dash_dot_dot'}
     */
    static #lineType(element) {
        if (element.is_dashed !== true) return 'default'
        const pattern = Array.isArray(element.stroke_dasharray)
            ? element.stroke_dasharray
            : [element.dash_length, element.dash_gap]
        const marks = pattern.filter((_, index) => index % 2 === 0)
        const dots = marks.filter(
            (mark, index) => Number(mark) < Number(pattern[index * 2 + 1])
        ).length
        if (!dots) return 'dash'
        if (dots === marks.length) return 'dot'
        return dots > 1 ? 'dash_dot_dot' : 'dash_dot'
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicStyle.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicStyle)
