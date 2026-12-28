// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds
 * @typedef {{ points: Point[], isClosed?: boolean }} Contour Points along a contour, the first one repeated at the end.
 */

/**
 * Tells which contours of a board edge are boards of their own and which ones
 * are cut out of them.
 *
 * As in KiCad, a file can hold several boards beside each other, and a cutout
 * can hold another board.
 */
export class KicadBoardPieces {
    /** Contours that reach less far into each other in millimeters only touch. */
    static #TOUCH_MM = 0.01

    /**
     * Groups contours by the board they belong to. A cutout that crosses
     * several boards belongs to each of them.
     * @template {Contour} T
     * @param {T[]} contours Contours, the largest one first.
     * @returns {{ outline: T, cutouts: T[] }[]} Boards, the largest one first.
     */
    static of(contours) {
        const pieces = []
        const placed = []
        for (const contour of contours) {
            const bounds = KicadBoardPieces.#bounds(contour.points)
            // A smaller one comes later, so the last one is the closest.
            const around = placed
                .map((other) => ({
                    other,
                    ...KicadBoardPieces.#reach(contour.points, bounds, other)
                }))
                .filter(({ isInside }) => isInside)
            const closest = around.at(-1)
            // Something that crosses an edge takes a part of the board away.
            const isCut = around.some(({ isOutside }) => isOutside)
            const isPiece = closest
                ? !isCut && closest.other.isCutout
                : contour.isClosed !== false || !pieces.length

            let piece = closest?.other.piece || pieces[0]
            if (isPiece) {
                piece = { outline: contour, cutouts: [] }
                pieces.push(piece)
            } else {
                // A slot can run across several boards.
                const cut = isCut
                    ? around
                          .filter(({ other }) => !other.isCutout)
                          .map(({ other }) => other.piece)
                    : [piece]
                for (const { cutouts } of cut) cutouts.push(contour)
            }
            placed.push({
                points: contour.points,
                bounds,
                piece,
                isCutout: !isPiece
            })
        }
        return pieces
    }

    /**
     * Tells on which sides of a contour another one runs.
     * @param {Point[]} points Points along the other one.
     * @param {Bounds} bounds Its bounds.
     * @param {{ points: Point[], bounds: Bounds }} contour Larger contour.
     * @returns {{ isInside: boolean, isOutside: boolean }} None of both along a shared edge.
     */
    static #reach(points, bounds, contour) {
        const reach = { isInside: false, isOutside: false }
        if (!KicadBoardPieces.#overlap(bounds, contour.bounds)) {
            return { isInside: false, isOutside: true }
        }
        for (let index = 1; index < points.length; index += 1) {
            const [start, end] = [points[index - 1], points[index]]
            // Between two crossings a line stays on one side.
            const stops = [
                0,
                ...KicadBoardPieces.#crossings(start, end, contour.points),
                1
            ]
            for (let stop = 1; stop < stops.length; stop += 1) {
                const part = (stops[stop - 1] + stops[stop]) / 2
                const middle = {
                    x: start.x + (end.x - start.x) * part,
                    y: start.y + (end.y - start.y) * part
                }
                if (KicadBoardPieces.#isOnEdge(middle, contour.points)) continue
                const side = KicadBoardPieces.#contains(contour.points, middle)
                reach[side ? 'isInside' : 'isOutside'] = true
                if (reach.isInside && reach.isOutside) return reach
            }
        }
        return reach
    }

    /**
     * Lists where a line meets a contour.
     * @param {Point} start Start of the line.
     * @param {Point} end End of the line.
     * @param {Point[]} points Points along the contour.
     * @returns {number[]} Parts of the line, in their order.
     */
    static #crossings(start, end, points) {
        const [dx, dy] = [end.x - start.x, end.y - start.y]
        const box = KicadBoardPieces.#bounds([start, end])
        const parts = []
        for (let index = 1; index < points.length; index += 1) {
            const [first, second] = [points[index - 1], points[index]]
            if (
                Math.max(first.x, second.x) < box.minX ||
                Math.min(first.x, second.x) > box.maxX ||
                Math.max(first.y, second.y) < box.minY ||
                Math.min(first.y, second.y) > box.maxY
            ) {
                continue
            }
            const [ex, ey] = [second.x - first.x, second.y - first.y]
            const turn = dx * ey - dy * ex
            if (turn) {
                const [ox, oy] = [first.x - start.x, first.y - start.y]
                const part = (ox * ey - oy * ex) / turn
                const other = (ox * dy - oy * dx) / turn
                if (part > 0 && part < 1 && other >= 0 && other <= 1) {
                    parts.push(part)
                }
                continue
            }
            // Lines side by side can still lie on each other for a while.
            const length = dx * dx + dy * dy
            for (const { x, y } of [first, second]) {
                const part = ((x - start.x) * dx + (y - start.y) * dy) / length
                if (part > 0 && part < 1) parts.push(part)
            }
        }
        return parts.sort((left, right) => left - right)
    }

    /**
     * Tells whether a point lies on a contour or as good as on it.
     * @param {Point} point Point.
     * @param {Point[]} points Points along the contour.
     * @returns {boolean}
     */
    static #isOnEdge({ x, y }, points) {
        const near = KicadBoardPieces.#TOUCH_MM
        for (let index = 1; index < points.length; index += 1) {
            const [first, second] = [points[index - 1], points[index]]
            if (
                Math.max(first.x, second.x) < x - near ||
                Math.min(first.x, second.x) > x + near ||
                Math.max(first.y, second.y) < y - near ||
                Math.min(first.y, second.y) > y + near
            ) {
                continue
            }
            const [dx, dy] = [second.x - first.x, second.y - first.y]
            const length = dx * dx + dy * dy
            const part = length
                ? ((x - first.x) * dx + (y - first.y) * dy) / length
                : 0
            const place = Math.min(1, Math.max(0, part))
            const distance = Math.hypot(
                first.x + dx * place - x,
                first.y + dy * place - y
            )
            if (distance <= near) return true
        }
        return false
    }

    /**
     * Tells whether a contour surrounds a point.
     * @param {Point[]} points Points along the contour.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static #contains(points, { x, y }) {
        let isInside = false
        for (let index = 1; index < points.length; index += 1) {
            const [first, second] = [points[index - 1], points[index]]
            if (
                first.y > y !== second.y > y &&
                x <
                    first.x +
                        ((y - first.y) * (second.x - first.x)) /
                            (second.y - first.y)
            ) {
                isInside = !isInside
            }
        }
        return isInside
    }

    /**
     * Tells whether two bounds share an area.
     * @param {Bounds} first First bounds.
     * @param {Bounds} second Second bounds.
     * @returns {boolean}
     */
    static #overlap(first, second) {
        return (
            first.minX < second.maxX &&
            first.maxX > second.minX &&
            first.minY < second.maxY &&
            first.maxY > second.minY
        )
    }

    /**
     * Measures how far points reach.
     * @param {Point[]} points Points.
     * @returns {Bounds}
     */
    static #bounds(points) {
        const bounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (const { x, y } of points) {
            bounds.minX = Math.min(bounds.minX, x)
            bounds.minY = Math.min(bounds.minY, y)
            bounds.maxX = Math.max(bounds.maxX, x)
            bounds.maxY = Math.max(bounds.maxY, y)
        }
        return bounds
    }
}
