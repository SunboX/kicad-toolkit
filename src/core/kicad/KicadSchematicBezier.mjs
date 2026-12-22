// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const SEGMENTS = 24

/** Tells what KiCad draws for a Bezier curve of a sheet, a symbol, or a board. */
export class KicadSchematicBezier {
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
