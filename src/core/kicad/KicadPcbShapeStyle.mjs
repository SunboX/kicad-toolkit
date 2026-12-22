// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadPcbDashedStroke } from './KicadPcbDashedStroke.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const { child } = SExpressionTree
const POLYGONS = new Set(['gr_poly', 'fp_poly'])
const CLOSED_SHAPES = new Set(['gr_circle', 'fp_circle', 'gr_rect', 'fp_rect'])

/** Tells the layers, the lines, and the filling of drawings of a board or a footprint. */
export class KicadPcbShapeStyle {
    /**
     * Names the layers of a shape. Copper without solder mask on it lies on a
     * copper layer and on a mask layer at once.
     * @param {Array} node Shape node.
     * @returns {string[]} One layer or more, an empty name if none is stated.
     */
    static layers(node) {
        const names = (child(node, 'layers') || child(node, 'layer') || [])
            .slice(1)
            .map(String)
        return names.length ? names : ['']
    }

    /**
     * Returns whether copper has no solder mask on it: one shape or track lies
     * on a copper layer and on the mask layer of the same side.
     * @param {string[]} layers Layers of the item.
     * @param {string} layer Copper layer of the item.
     * @returns {boolean}
     */
    static hasMaskOpening(layers, layer) {
        const face = /^([FB])\.Cu$/u.exec(layer)?.[1]
        return (
            Boolean(face) &&
            [`${face}.Mask`, '*.Mask', 'F&B.Mask'].some((name) =>
                layers.includes(name)
            )
        )
    }

    /**
     * Resolves the copper layer of a track, and whether solder mask covers it.
     * @param {Array} node Track node.
     * @returns {{ layer: string, hasMaskOpening?: true }}
     */
    static track(node) {
        const layers = KicadPcbShapeStyle.layers(node)
        const layer = layers.find((name) => name.endsWith('.Cu')) || layers[0]
        return {
            layer,
            ...(KicadPcbShapeStyle.hasMaskOpening(layers, layer)
                ? { hasMaskOpening: true }
                : {}),
            ...KicadPcbShapeStyle.maskMargin(node, layer)
        }
    }

    /**
     * Reads how far the opening in the solder mask reaches beyond the copper.
     * @param {Array} node Shape or track node.
     * @param {string} layer Copper layer of the item.
     * @returns {{ maskMargin?: number }} Margin in millimeters, if one is stated.
     */
    static maskMargin(node, layer) {
        const margin = Number(child(node, 'solder_mask_margin')?.[1])
        const isOpen = KicadPcbShapeStyle.hasMaskOpening(
            KicadPcbShapeStyle.layers(node),
            layer
        )
        return isOpen && margin ? { maskMargin: margin } : {}
    }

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
     * Names the style of a line with gaps.
     * @param {Array} node Item node.
     * @returns {string} Style, or an empty name for a line without gaps.
     */
    static gapStyle(node) {
        const style = String(child(child(node, 'stroke'), 'type')?.[1] || '')
        return KicadPcbDashedStroke.hasGaps(style) ? style : ''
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
