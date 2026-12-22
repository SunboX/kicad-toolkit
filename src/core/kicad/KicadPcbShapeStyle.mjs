// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

const { child } = SExpressionTree
const POLYGONS = new Set(['gr_poly', 'fp_poly'])
const CLOSED_SHAPES = new Set(['gr_circle', 'fp_circle', 'gr_rect', 'fp_rect'])

/** Tells the lines and the filling of drawings of a board or a footprint. */
export class KicadPcbShapeStyle {
    /**
     * Resolves stroke width from modern or legacy syntax.
     * @param {Array} node Item node.
     * @param {number} fallback Fallback width.
     * @returns {number}
     */
    static strokeWidth(node, fallback) {
        const value =
            child(child(node, 'stroke'), 'width')?.[1] ??
            child(node, 'width')?.[1]
        const width = Number(value)
        return value !== undefined && Number.isFinite(width) ? width : fallback
    }

    /**
     * Resolves fill mode from KiCad shape syntax. Earlier versions state no
     * fill: they fill every polygon, and circles and rectangles without a line.
     * @param {Array} node Shape node.
     * @param {string} layer Layer name.
     * @returns {boolean}
     */
    static isFilled(node, layer) {
        const values = (child(node, 'fill') || [])
            .slice(1)
            .flatMap((entry) => (Array.isArray(entry) ? entry.slice(1) : entry))
            .map(String)
        if (values.some((value) => ['yes', 'solid'].includes(value)))
            return true
        if (values.some((value) => ['no', 'none'].includes(value))) return false
        // Lines of the board outline enclose the board, not an area on it.
        if (layer === 'Edge.Cuts') return false
        return (
            POLYGONS.has(node[0]) ||
            (CLOSED_SHAPES.has(node[0]) &&
                KicadPcbShapeStyle.strokeWidth(node, 0) === 0)
        )
    }
}
