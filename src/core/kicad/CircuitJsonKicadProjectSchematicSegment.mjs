// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

// KiCad stores the coordinates of a sheet as multiples of 100 nanometers.
const SMALLEST_STEP = 0.0001

/**
 * Compares points and straight lines of a KiCad sheet.
 */
export class CircuitJsonKicadProjectSchematicSegment {
    /**
     * Returns a key that equal points share.
     * @param {{ x: number, y: number }} point Point on the sheet.
     * @returns {string}
     */
    static pointKey(point) {
        return (
            Math.round(point.x / SMALLEST_STEP) +
            ':' +
            Math.round(point.y / SMALLEST_STEP)
        )
    }

    /**
     * Returns a key that equal lines share, whichever way they run.
     * @param {{ start: { x: number, y: number }, end: { x: number, y: number } }} segment Line on the sheet.
     * @returns {string}
     */
    static key(segment) {
        return [segment.start, segment.end]
            .map((point) =>
                CircuitJsonKicadProjectSchematicSegment.pointKey(point)
            )
            .toSorted()
            .join('|')
    }

    /**
     * Tells whether a point lies on a line, but at neither end of it.
     * @param {{ x: number, y: number }} point Point on the sheet.
     * @param {{ start: { x: number, y: number }, end: { x: number, y: number } }} segment Line on the sheet.
     * @returns {boolean}
     */
    static isInside(point, { start, end }) {
        const dx = end.x - start.x
        const dy = end.y - start.y
        const length = Math.hypot(dx, dy)
        if (length <= SMALLEST_STEP) return false
        const along =
            ((point.x - start.x) * dx + (point.y - start.y) * dy) / length
        const beside =
            Math.abs((point.x - start.x) * dy - (point.y - start.y) * dx) /
            length
        return (
            along > SMALLEST_STEP &&
            along < length - SMALLEST_STEP &&
            beside < SMALLEST_STEP
        )
    }

    /**
     * Returns the direction from one point to another along the nearer axis.
     * @param {{ x: number, y: number }} from First point.
     * @param {{ x: number, y: number }} to Second point.
     * @returns {'left' | 'right' | 'up' | 'down'}
     */
    static direction(from, to) {
        const dx = to.x - from.x
        const dy = to.y - from.y
        if (Math.abs(dx) >= Math.abs(dy)) return dx < 0 ? 'left' : 'right'
        return dy < 0 ? 'up' : 'down'
    }

    /**
     * Returns the distance of two points.
     * @param {{ x: number, y: number }} from First point.
     * @param {{ x: number, y: number }} to Second point.
     * @returns {number}
     */
    static distance(from, to) {
        return Math.hypot(to.x - from.x, to.y - from.y)
    }

    /**
     * Reads the ends of a line, a trace, or an edge.
     * @param {object} element CircuitJSON row or edge.
     * @returns {{ start: { x: number, y: number }, end: { x: number, y: number } } | null}
     */
    static ends(element) {
        const [start, end] = [
            [element?.from, element?.start, element?.x1, element?.y1],
            [element?.to, element?.end, element?.x2, element?.y2]
        ].map(([first, second, x, y]) =>
            Utils.point(first || second || { x, y })
        )
        return start && end ? { start, end } : null
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicSegment.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicSegment)
