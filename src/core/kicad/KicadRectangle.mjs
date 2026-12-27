// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'
import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadArcTolerance } from './KicadArcTolerance.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const { child, numberValue, vec2 } = SExpressionTree

/** Distance in millimeters that the short lines of a round corner may leave it. */
const TOLERANCE = 0.005

/**
 * Points up to this distance in millimeters are one. KiCad halves whole
 * nanometers, so that one of an odd length remains between two round corners.
 */
const SAME_PLACE = 1.5e-6

/** Distance of the middle of a round corner to both of its sides at radius 1. */
const INSET = 1 - Math.SQRT1_2

/**
 * A place in millimeters.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * Place of the part that owns a rectangle.
 * @typedef {{ x?: number, y?: number, rotation?: number, scaleX?: number, scaleY?: number }} Transform
 */

/**
 * A straight side or a round corner of a rectangle.
 * @typedef {{ type: 'line' | 'arc', start: Point, mid?: Point, end: Point }} Side
 */

/**
 * Reads the outlines of rectangles. Their corners are round where the file
 * states a radius, as KiCad does since version 10.
 */
export class KicadRectangle {
    /**
     * Reads the radius of the corners. It reaches at most to the middle of the
     * shorter side.
     * @param {Array} node Rectangle node.
     * @returns {number} Zero for a rectangle with sharp corners.
     */
    static radius(node) {
        const [first, , opposite] = KicadRectangle.corners(node)
        const limit =
            Math.min(
                Math.abs(opposite.x - first.x),
                Math.abs(opposite.y - first.y)
            ) / 2
        return Math.max(
            0,
            Math.min(numberValue(child(node, 'radius'), 0), limit)
        )
    }

    /**
     * Lists the four corners, beginning with the one that the file states first.
     * @param {Array} node Rectangle node.
     * @param {Transform} [transform] Place of the owning part.
     * @returns {Point[]}
     */
    static corners(node, transform = {}) {
        const start = vec2(child(node, 'start'))
        const end = vec2(child(node, 'end'))
        return [
            start,
            { x: end.x, y: start.y },
            end,
            { x: start.x, y: end.y }
        ].map((point) => KicadRectangle.#place(point, transform))
    }

    /**
     * Lists the points of the outline. Round corners become short lines.
     * @param {Array} node Rectangle node.
     * @param {Transform} [transform] Place of the owning part.
     * @returns {Point[]}
     */
    static points(node, transform = {}) {
        // Under unequal scales a round corner becomes elliptical. Sample
        // the original arc before moving the points into board coordinates.
        if (
            transform.scaleX !== transform.scaleY &&
            KicadRectangle.radius(node)
        ) {
            return KicadRectangle.points(node).map((point) =>
                KicadRectangle.#place(point, transform)
            )
        }
        const arcs = KicadRectangle.#roundCorners(node, transform)
        if (!arcs.length) return KicadRectangle.corners(node, transform)

        const sampling = KicadArcTolerance.sampling(
            KicadRectangle.radius(node) * (transform.scaleX ?? 1),
            TOLERANCE
        )
        const points = arcs.flatMap(({ start, mid, end }) => [
            start,
            ...KicadArcGeometry.toPolyline(start, mid, end, sampling).slice(
                1,
                -1
            ),
            end
        ])
        return points.filter((point, index) => {
            const next = points[(index + 1) % points.length]
            return !KicadRectangle.#isSame(point, next)
        })
    }

    /**
     * Lists the straight sides and round corners as KiCad draws a dashed line
     * along them: clockwise, and with one half circle for two corners that have
     * no side between them. A slanted rectangle is a polygon for KiCad, so that
     * only its points count.
     * @param {Array} node Rectangle node.
     * @param {Transform} [transform] Place of the owning part.
     * @returns {Side[]} Nothing for a slanted rectangle or one with sharp corners.
     */
    static sides(node, transform = {}) {
        if (transform.scaleX !== transform.scaleY) return []
        const corners = KicadRectangle.#roundCorners(node, transform)
        if (!corners.length || (transform.rotation || 0) % 90) return []

        const arcs = KicadRectangle.#joinCorners(corners)
        return arcs.flatMap((arc, index) => {
            const start = arc.end
            const end = arcs[(index + 1) % arcs.length].start
            return KicadRectangle.#isSame(start, end)
                ? [arc]
                : [arc, { type: 'line', start, end }]
        })
    }

    /**
     * Builds the round corners, clockwise from the upper left one of the part.
     * @param {Array} node Rectangle node.
     * @param {Transform} transform Place of the owning part.
     * @returns {Side[]} Nothing for a rectangle with sharp corners.
     */
    static #roundCorners(node, transform) {
        const radius = KicadRectangle.radius(node)
        if (!radius) return []

        const [first, , opposite] = KicadRectangle.corners(node)
        const [left, right] = [first.x, opposite.x].sort((a, b) => a - b)
        const [top, bottom] = [first.y, opposite.y].sort((a, b) => a - b)
        return [
            { x: left, y: top, inX: 1, inY: 1 },
            { x: right, y: top, inX: -1, inY: 1 },
            { x: right, y: bottom, inX: -1, inY: -1 },
            { x: left, y: bottom, inX: 1, inY: -1 }
        ].map(({ x, y, inX, inY }, index) => {
            const at = (wayX, wayY) =>
                KicadRectangle.#place(
                    { x: x + inX * wayX, y: y + inY * wayY },
                    transform
                )
            const ends = [at(0, radius), at(radius, 0)]
            // The way round enters every other corner along the top or bottom.
            const [start, end] = index % 2 ? ends.reverse() : ends
            const mid = at(radius * INSET, radius * INSET)
            return { type: 'arc', start, mid, end }
        })
    }

    /**
     * Joins corners without a straight side between them to half circles.
     * @param {Side[]} corners Round corners, clockwise.
     * @returns {Side[]}
     */
    static #joinCorners(corners) {
        const [first, second, third, last] = corners
        const pairs = KicadRectangle.#isSame(last.end, first.start)
            ? [last, first, second, third]
            : KicadRectangle.#isSame(first.end, second.start)
              ? corners
              : []
        if (!pairs.length) return corners

        return [pairs.slice(0, 2), pairs.slice(2)].map(([from, to]) => ({
            type: 'arc',
            start: from.start,
            mid: from.end,
            end: to.end
        }))
    }

    /**
     * Tells whether two points are one for KiCad.
     * @param {Point} first First point.
     * @param {Point} second Second point.
     * @returns {boolean}
     */
    static #isSame(first, second) {
        return Geometry.distance(first, second) <= SAME_PLACE
    }

    /**
     * Moves and turns a point with its part.
     * @param {Point} point Point in the frame of the part.
     * @param {Transform} transform Place of the part.
     * @returns {Point}
     */
    static #place(point, transform) {
        const { x = 0, y = 0, rotation = 0 } = transform
        return Geometry.transformPoint(point, {
            ...transform,
            x,
            y,
            rotation: -rotation
        })
    }
}
