// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Number of corners that a round end of a line has. */
const END_CORNERS = 12

/**
 * A point in millimeters.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * Traces the outline of lines that a round pen draws. Where letters are holes
 * in copper, their lines need one outline together.
 */
export class KicadStrokeOutline {
    /**
     * Joins the areas of all lines.
     * @param {Point[][]} strokes Lines.
     * @param {number} width Width of the pen.
     * @returns {{ outlines: Point[][], holes: Point[][] }} Outlines, and the free areas that they enclose.
     */
    static trace(strokes, width) {
        const shapes = strokes
            .flatMap((stroke) =>
                stroke.length === 1
                    ? [[stroke[0], stroke[0]]]
                    : stroke
                          .slice(1)
                          .map((point, index) => [stroke[index], point])
            )
            .map(([start, end], index) =>
                KicadStrokeOutline.#shape(start, end, width / 2, index)
            )
        const loops = KicadStrokeOutline.#loops(
            KicadStrokeOutline.#outerParts(shapes)
        )
        const result = { outlines: [], holes: [] }
        for (const loop of loops) {
            const area = KicadStrokeOutline.#area(loop)
            // Leftovers of the calculation are no areas.
            if (Math.abs(area) < width * width * 1e-3) continue
            result[area > 0 ? 'outlines' : 'holes'].push(loop)
        }
        return result
    }

    /**
     * Builds the area of a straight line. Each one turns the corners of its
     * round ends and changes its width a little, by less than a thousandth, so
     * that no two areas share a side.
     * @param {Point} start Start.
     * @param {Point} end End.
     * @param {number} radius Half of the width.
     * @param {number} index Number of the line.
     * @returns {{ points: Point[], minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #shape(start, end, radius, index) {
        const angle = Math.atan2(end.y - start.y, end.x - start.x)
        const shift = 0.1 + 0.8 * ((index * 0.618034) % 1)
        const reach = radius * (1 + 0.0009 * ((index * 0.414214) % 1))
        const points = [
            [end, angle - Math.PI / 2],
            [start, angle + Math.PI / 2]
        ].flatMap(([center, from]) =>
            Array.from({ length: END_CORNERS }, (_, step) => {
                const at = from + ((step + shift) * Math.PI) / END_CORNERS
                return {
                    x: center.x + reach * Math.cos(at),
                    y: center.y + reach * Math.sin(at)
                }
            })
        )
        const xs = points.map(({ x }) => x)
        const ys = points.map(({ y }) => y)
        return {
            points,
            minX: Math.min(...xs),
            minY: Math.min(...ys),
            maxX: Math.max(...xs),
            maxY: Math.max(...ys)
        }
    }

    /**
     * Cuts the sides of all areas where they cross and keeps the parts that lie
     * in no other area.
     * @param {{ points: Point[], minX: number, minY: number, maxX: number, maxY: number }[]} shapes Convex areas.
     * @returns {{ from: Point, to: Point }[]} Parts. The ends of parts that meet are the same object.
     */
    static #outerParts(shapes) {
        const sides = shapes.map(({ points }) =>
            points.map((from, index) => ({
                from,
                to: points[(index + 1) % points.length],
                cuts: []
            }))
        )
        const near = shapes.map((shape, index) =>
            shapes.flatMap((other, place) =>
                place !== index &&
                shape.minX <= other.maxX &&
                other.minX <= shape.maxX &&
                shape.minY <= other.maxY &&
                other.minY <= shape.maxY
                    ? [place]
                    : []
            )
        )
        near.forEach((places, index) => {
            for (const place of places) {
                if (place < index) continue
                for (const a of sides[index]) {
                    for (const b of sides[place]) {
                        KicadStrokeOutline.#cut(a, b)
                    }
                }
            }
        })

        return sides.flatMap((own, index) =>
            own.flatMap(({ from, to, cuts }) => {
                const points = [
                    from,
                    ...cuts
                        .sort((a, b) => a.share - b.share)
                        .map(({ point }) => point),
                    to
                ]
                return points
                    .slice(1)
                    .map((point, step) => ({ from: points[step], to: point }))
                    .filter(
                        (part) =>
                            !near[index].some((place) =>
                                KicadStrokeOutline.#contains(
                                    shapes[place].points,
                                    {
                                        x: (part.from.x + part.to.x) / 2,
                                        y: (part.from.y + part.to.y) / 2
                                    }
                                )
                            )
                    )
            })
        )
    }

    /**
     * Notes the point where two sides cross.
     * @param {{ from: Point, to: Point, cuts: object[] }} a First side.
     * @param {{ from: Point, to: Point, cuts: object[] }} b Second side.
     * @returns {void}
     */
    static #cut(a, b) {
        const [ax, ay] = [a.to.x - a.from.x, a.to.y - a.from.y]
        const [bx, by] = [b.to.x - b.from.x, b.to.y - b.from.y]
        const [x, y] = [b.from.x - a.from.x, b.from.y - a.from.y]
        const cross = ax * by - ay * bx
        if (!cross) return
        const onA = (x * by - y * bx) / cross
        const onB = (x * ay - y * ax) / cross
        if (onA <= 0 || onA >= 1 || onB <= 0 || onB >= 1) return
        const point = { x: a.from.x + ax * onA, y: a.from.y + ay * onA }
        a.cuts.push({ share: onA, point })
        b.cuts.push({ share: onB, point })
    }

    /**
     * Returns whether a convex area contains a point.
     * @param {Point[]} points Corners.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static #contains(points, { x, y }) {
        return points.every((from, index) => {
            const to = points[(index + 1) % points.length]
            return (
                (to.x - from.x) * (y - from.y) -
                    (to.y - from.y) * (x - from.x) >
                0
            )
        })
    }

    /**
     * Joins parts to closed lines.
     * @param {{ from: Point, to: Point }[]} parts Parts.
     * @returns {Point[][]}
     */
    static #loops(parts) {
        const next = new Map(parts.map(({ from, to }) => [from, to]))
        const loops = []
        for (const start of next.keys()) {
            const loop = []
            let point = start
            while (next.has(point)) {
                loop.push(point)
                const to = next.get(point)
                next.delete(point)
                point = to
            }
            if (point === start && loop.length > 2) loops.push(loop)
        }
        return loops
    }

    /**
     * Computes the area of a closed line, negative for a hole.
     * @param {Point[]} loop Corners.
     * @returns {number}
     */
    static #area(loop) {
        return (
            loop.reduce((sum, { x, y }, index) => {
                const next = loop[(index + 1) % loop.length]
                return sum + x * next.y - next.x * y
            }, 0) / 2
        )
    }
}
