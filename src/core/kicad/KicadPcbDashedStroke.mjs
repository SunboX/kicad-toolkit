// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadSchematicBezier } from './KicadSchematicBezier.mjs'

// Lengths of dashes, dots, and gaps, as multiples of the width of the line.
const DASH = 11
const DOT = 0.2
const GAP = 4

/** Lengths of the lines of each style. A gap follows every one of them. */
const STYLES = {
    dash: [DASH],
    dot: [DOT],
    dash_dot: [DASH, DOT],
    dash_dot_dot: [DASH, DOT, DOT]
}

/** Width in millimeters that sets the pattern of lines without a width. */
const HAIRLINE = 0.1

/** Shapes whose corners KiCad goes round clockwise, whatever the file states. */
const RECTANGLES = /^(?:gr|fp)_(?:rect|bbox|text_box)$|^table/u

/**
 * Splits dashed shapes into the lines that KiCad draws for them. Such a shape
 * has no filling, even where the file asks for one.
 */
export class KicadPcbDashedStroke {
    /**
     * Returns whether a style of lines has gaps.
     * @param {string | undefined} style Style of a line.
     * @returns {boolean}
     */
    static hasGaps(style) {
        return Object.hasOwn(STYLES, String(style))
    }

    /**
     * Splits a shape. KiCad draws a curve as short lines that each start the
     * pattern anew, so that a curve has dots but hardly ever a gap after a dash.
     * @param {object} drawing Parsed drawing.
     * @returns {object[]} Lines and arcs, or the drawing itself if it has no gaps.
     */
    static pieces(drawing) {
        const { strokeStyle, type } = drawing
        if (!KicadPcbDashedStroke.hasGaps(strokeStyle)) return [drawing]

        const pattern = STYLES[strokeStyle].map(
            (length) => length * (drawing.strokeWidth || HAIRLINE)
        )
        const gap = GAP * (drawing.strokeWidth || HAIRLINE)
        if (type === 'line') {
            return KicadPcbDashedStroke.#lines(
                drawing,
                [drawing.start, drawing.end],
                pattern,
                gap
            )
        }
        if (type === 'polygon' || type === 'rect') {
            return KicadPcbDashedStroke.#lines(
                drawing,
                KicadPcbDashedStroke.#corners(drawing),
                pattern,
                gap
            )
        }
        if (type === 'curve') {
            const points = KicadSchematicBezier.points(drawing.points)
            const hasGaps = points
                .slice(1)
                .some(
                    ({ x, y }, index) =>
                        Math.hypot(x - points[index].x, y - points[index].y) >
                        pattern[0]
                )
            return hasGaps
                ? KicadPcbDashedStroke.#lines(drawing, points, pattern, gap)
                : [drawing]
        }
        if (type === 'arc' || type === 'circle') {
            return KicadPcbDashedStroke.#arcs(drawing, pattern, gap)
        }
        return [drawing]
    }

    /**
     * Lists the corners of a closed shape, the first one again at the end.
     * @param {object} drawing Parsed drawing.
     * @returns {{ x: number, y: number }[]}
     */
    static #corners({ type, sourceType, points, start, end }) {
        const corners =
            type === 'rect'
                ? [
                      start,
                      { x: end.x, y: start.y },
                      end,
                      { x: start.x, y: end.y }
                  ]
                : [...points]
        const area = corners.reduce((sum, { x, y }, index) => {
            const next = corners[(index + 1) % corners.length]
            return sum + x * next.y - next.x * y
        }, 0)
        if (area < 0 && RECTANGLES.test(String(sourceType))) corners.reverse()
        return [...corners, corners[0]]
    }

    /**
     * Splits straight lines. Each one starts the pattern anew.
     * @param {object} drawing Parsed drawing.
     * @param {{ x: number, y: number }[]} points Ends of the lines.
     * @param {number[]} pattern Lengths of dashes and dots.
     * @param {number} gap Length of a gap.
     * @returns {object[]}
     */
    static #lines(drawing, points, pattern, gap) {
        const pieces = []
        for (let index = 1; index < points.length; index += 1) {
            const [from, to] = [points[index - 1], points[index]]
            const length = Math.hypot(to.x - from.x, to.y - from.y)
            if (!length) continue
            const at = (distance) => ({
                x: from.x + ((to.x - from.x) * distance) / length,
                y: from.y + ((to.y - from.y) * distance) / length
            })
            for (const [start, end] of KicadPcbDashedStroke.#spans(
                length,
                pattern,
                gap
            )) {
                pieces.push({ type: 'line', start: at(start), end: at(end) })
            }
        }
        return KicadPcbDashedStroke.#drawings(drawing, pieces)
    }

    /**
     * Splits an arc, or a circle from the point that the file states on it.
     * KiCad goes along both clockwise.
     * @param {object} drawing Parsed drawing.
     * @param {number[]} pattern Lengths of dashes and dots.
     * @param {number} gap Length of a gap.
     * @returns {object[]}
     */
    static #arcs(drawing, pattern, gap) {
        const { type, start, mid, end } = drawing
        const arc =
            type === 'circle'
                ? { center: drawing.center, radius: drawing.radius }
                : KicadArcGeometry.fromThreePoints(start, mid, end)
        // An arc without a bend is a line.
        if (!arc) {
            return KicadPcbDashedStroke.#lines(
                drawing,
                [start, end],
                pattern,
                gap
            )
        }
        const { center, radius } = arc
        const angleOf = (point) =>
            Math.atan2(point.y - center.y, point.x - center.x)
        const turn = 2 * Math.PI
        const between = (from, to) => (((to - from) % turn) + turn) % turn

        let from = drawing.startAngle || 0
        let sweep = turn
        if (type === 'arc') {
            const [a, m, b] = [start, mid, end].map(angleOf)
            const isClockwise = between(a, m) <= between(a, b)
            from = isClockwise ? a : b
            sweep = isClockwise ? between(a, b) : between(b, a)
        }
        const at = (distance) => ({
            x: center.x + radius * Math.cos(from + distance / radius),
            y: center.y + radius * Math.sin(from + distance / radius)
        })
        return KicadPcbDashedStroke.#drawings(
            drawing,
            KicadPcbDashedStroke.#spans(sweep * radius, pattern, gap).map(
                ([first, last]) => ({
                    type: 'arc',
                    start: at(first),
                    mid: at((first + last) / 2),
                    end: at(last)
                })
            )
        )
    }

    /**
     * Places the pattern on a length.
     * @param {number} length Length.
     * @param {number[]} pattern Lengths of dashes and dots.
     * @param {number} gap Length of a gap.
     * @returns {number[][]} Start and end of every dash and dot.
     */
    static #spans(length, pattern, gap) {
        const spans = []
        let place = 0
        for (let index = 0; place < length; index += 1) {
            const end = place + pattern[index % pattern.length]
            spans.push([place, Math.min(end, length)])
            place = end + gap
        }
        return spans
    }

    /**
     * Completes the pieces with the layer, the owner, and the net of the shape.
     * @param {object} drawing Parsed drawing.
     * @param {object[]} pieces Shapes of the pieces.
     * @returns {object[]}
     */
    static #drawings(drawing, pieces) {
        const { points, center, radius, strokeStyle, ...common } = drawing
        return pieces.map((piece, index) => ({
            ...common,
            fill: false,
            ...piece,
            id: `${drawing.id}:dash:${index}`
        }))
    }
}
