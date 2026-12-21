// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const HATCHES = new Set(['hatch', 'reverse_hatch', 'cross_hatch'])
const SEGMENTS = 24

/** Tells what KiCad draws for a Bezier curve of a sheet or a symbol. */
export class KicadSchematicBezier {
    /**
     * Checks whether KiCad fills the area between a curve and the straight
     * line through its ends. It hatches closed shapes only, so a curve with a
     * hatch stays empty.
     * @param {unknown} fill Fill type of the curve.
     * @returns {boolean}
     */
    static isFilled(fill) {
        const type = String(fill || 'none').toLowerCase()
        return type !== 'none' && !HATCHES.has(type)
    }

    /**
     * Returns points along a cubic curve, both ends included.
     * @param {{ x: number, y: number }[]} controlPoints Start, two control points, and end.
     * @returns {{ x: number, y: number }[]}
     */
    static points(controlPoints) {
        if (controlPoints.length !== 4) return controlPoints
        return Array.from({ length: SEGMENTS + 1 }, (_, index) => {
            const t = index / SEGMENTS
            const inverse = 1 - t
            const weights = [
                inverse ** 3,
                3 * inverse ** 2 * t,
                3 * inverse * t ** 2,
                t ** 3
            ]
            const along = (axis) =>
                controlPoints.reduce(
                    (sum, point, order) => sum + weights[order] * point[axis],
                    0
                )
            return { x: along('x'), y: along('y') }
        })
    }
}
