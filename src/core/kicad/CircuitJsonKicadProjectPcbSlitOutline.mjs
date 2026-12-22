// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Turns an area with holes into one outline, since no shape of KiCad has holes.
 * A slit without a width leads to each of them.
 */
export class CircuitJsonKicadProjectPcbSlitOutline {
    /**
     * Builds the outline.
     * @param {{ x: number, y: number }[]} outer Outline of the area.
     * @param {{ x: number, y: number }[][]} holes Outlines of its holes.
     * @returns {{ x: number, y: number }[]}
     */
    static points(outer, holes) {
        const direction = Math.sign(
            CircuitJsonKicadProjectPcbSlitOutline.#area(outer)
        )
        // The slits lead to the left, so that a hole reaches the outline or a
        // hole that has its slit already.
        return holes
            .filter((hole) => hole.length > 2)
            .map((hole) => {
                const points =
                    Math.sign(
                        CircuitJsonKicadProjectPcbSlitOutline.#area(hole)
                    ) === direction
                        ? [...hole].reverse()
                        : hole
                const first = points.reduce(
                    (best, { x, y }, index) =>
                        x < points[best].x ||
                        (x === points[best].x && y < points[best].y)
                            ? index
                            : best,
                    0
                )
                return [...points.slice(first), ...points.slice(0, first)]
            })
            .sort(([a], [b]) => a.x - b.x || a.y - b.y)
            .reduce(CircuitJsonKicadProjectPcbSlitOutline.#join, outer)
    }

    /**
     * Joins one hole with an outline.
     * @param {{ x: number, y: number }[]} outline Outline.
     * @param {{ x: number, y: number }[]} hole Hole, its leftmost point first.
     * @returns {{ x: number, y: number }[]}
     */
    static #join(outline, hole) {
        const [start] = hole
        const slit = outline.reduce(
            (best, a, index) => {
                const b = outline[(index + 1) % outline.length]
                if (a.y > start.y === b.y > start.y) return best
                const x = a.x + ((start.y - a.y) / (b.y - a.y)) * (b.x - a.x)
                return x <= start.x && x > best.x ? { x, index } : best
            },
            { x: -Infinity, index: -1 }
        )
        if (slit.index < 0) return outline
        const end = { x: slit.x, y: start.y }
        return [
            ...outline.slice(0, slit.index + 1),
            end,
            ...hole,
            start,
            end,
            ...outline.slice(slit.index + 1)
        ]
    }

    /**
     * Measures twice the area inside an outline.
     * @param {{ x: number, y: number }[]} points Outline.
     * @returns {number} Negative for a clockwise outline.
     */
    static #area(points) {
        return points.reduce((sum, { x, y }, index) => {
            const next = points[(index + 1) % points.length]
            return sum + x * next.y - next.x * y
        }, 0)
    }
}
