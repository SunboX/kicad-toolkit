// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// KiCad keeps the places of a sheet in steps of 0.0001 mm.
const STEPS_PER_MM = 10000

/** Tells where KiCad closes the outline of a polyline. */
export class KicadSchematicPolyline {
    /**
     * Checks whether a polyline ends where it starts. KiCad leaves the outline
     * of every other polyline open, also when it fills the area.
     * @param {{ x: number, y: number }[]} points Points of the polyline.
     * @returns {boolean}
     */
    static isClosed(points) {
        const [first, last] = [points[0], points.at(-1)]
        return ['x', 'y'].every(
            (axis) =>
                Math.round(first?.[axis] * STEPS_PER_MM) ===
                Math.round(last?.[axis] * STEPS_PER_MM)
        )
    }

    /**
     * Returns the outline of a rule area. KiCad closes it always, also when the
     * file does not repeat the first point at the end.
     * @param {{ x: number, y: number }[]} points Points of the rule area.
     * @returns {{ x: number, y: number }[]}
     */
    static closed(points) {
        return points.length < 2 || KicadSchematicPolyline.isClosed(points)
            ? points
            : [...points, points[0]]
    }
}
