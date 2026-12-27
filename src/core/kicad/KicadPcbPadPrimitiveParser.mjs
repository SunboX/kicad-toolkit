// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'
import { KicadFootprintTransform } from './KicadFootprintTransform.mjs'
import { KicadPcbPointListParser } from './KicadPcbPointListParser.mjs'
import { KicadRectangle } from './KicadRectangle.mjs'
import { KicadPcbShapeStyle } from './KicadPcbShapeStyle.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const { child, children, vec2 } = SExpressionTree

/** KiCad draws a line without a width with this one, in millimeters. */
const DEFAULT_LINE_WIDTH = 0.1

const TYPES = {
    gr_line: 'line',
    gr_vector: 'line',
    gr_circle: 'circle',
    gr_arc: 'arc',
    gr_curve: 'curve'
}

/** Marks for the spokes and for the number of a pad, which are no copper. */
const TEMPLATES = new Set(['gr_vector', 'gr_bbox'])

/**
 * Parses the shapes of pads that have a form of their own.
 */
export class KicadPcbPadPrimitiveParser {
    /**
     * Parses the shapes of a pad.
     * @param {Array | undefined} node Primitives node.
     * @returns {object[]} Shapes in the frame of the pad.
     */
    static parse(node) {
        return children(node).map(KicadPcbPadPrimitiveParser.#parseShape)
    }

    /**
     * Scales custom copper in the pad's own axes.
     * @param {object[]} shapes Local primitives.
     * @param {number} scaleX Pad X scale.
     * @param {number} scaleY Pad Y scale.
     * @returns {object[]} Scaled primitives.
     */
    static scale(shapes, scaleX, scaleY) {
        if (!shapes.length) return shapes
        const frame = { x: 0, y: 0, rotation: 0, scaleX, scaleY }
        const scaled = ({ x, y }) => ({ x: x * scaleX, y: y * scaleY })
        return shapes.flatMap((shape) => {
            const { start, mid, end, center, points, ...base } = shape
            base.strokeWidth *= KicadFootprintTransform.linearScale(frame)
            if (scaleX !== scaleY && (center || mid)) {
                return KicadFootprintTransform.stretchedArc(shape, frame).map(
                    (piece) => ({ ...base, ...piece })
                )
            }
            if (points) return { ...base, points: points.map(scaled) }
            if (center)
                return { ...base, center: scaled(center), end: scaled(end) }
            return {
                ...base,
                start: scaled(start),
                ...(mid ? { mid: scaled(mid) } : {}),
                end: scaled(end)
            }
        })
    }

    /**
     * Parses one shape.
     * @param {Array} node Shape node.
     * @returns {object}
     */
    static #parseShape(node) {
        const sourceType = String(node[0] || '')
        const type = TYPES[sourceType] || 'polygon'
        const layer = String(child(node, 'layer')?.[1] || '')
        const fill = KicadPcbShapeStyle.isFilled(node, layer)
        const base = {
            sourceType,
            type,
            layer,
            strokeWidth:
                KicadPcbShapeStyle.strokeWidth(node, 0) ||
                (fill ? 0 : DEFAULT_LINE_WIDTH),
            fill,
            ...(TEMPLATES.has(sourceType) ? { isTemplate: true } : {})
        }
        if (type === 'line') {
            return {
                ...base,
                start: vec2(child(node, 'start')),
                end: vec2(child(node, 'end'))
            }
        }
        if (type === 'circle') {
            return {
                ...base,
                center: vec2(child(node, 'center')),
                end: vec2(child(node, 'end'))
            }
        }
        if (type === 'arc') {
            return { ...base, ...KicadPcbPadPrimitiveParser.#arcPoints(node) }
        }
        return {
            ...base,
            points: child(node, 'pts')
                ? KicadPcbPointListParser.parsePoints(child(node, 'pts'))
                : KicadPcbPadPrimitiveParser.#rectanglePoints(node)
        }
    }

    /**
     * Parses the three points of an arc. Files up to KiCad 5 state the center
     * as the start, the first point as the end, and the angle between both ends.
     * @param {Array} node Arc node.
     * @returns {{ start: { x: number, y: number }, mid: { x: number, y: number }, end: { x: number, y: number } }}
     */
    static #arcPoints(node) {
        const start = vec2(child(node, 'start'))
        const end = vec2(child(node, 'end'))
        const angle = child(node, 'angle')
        if (child(node, 'mid') || !angle) {
            return { start, mid: vec2(child(node, 'mid')), end }
        }
        const turned = (rotation) =>
            Geometry.transformPoint(
                { x: end.x - start.x, y: end.y - start.y },
                { ...start, rotation }
            )
        const sweep = Number(angle[1]) || 0
        return { start: end, mid: turned(sweep / 2), end: turned(sweep) }
    }

    /**
     * Parses the outline of a rectangle.
     * @param {Array} node Rectangle node.
     * @returns {{ x: number, y: number }[]}
     */
    static #rectanglePoints(node) {
        return child(node, 'start') && child(node, 'end')
            ? KicadRectangle.points(node)
            : []
    }
}
