// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds
 */

/**
 * Tells how points and lines lie to a contour, which is a list of points with
 * the first one repeated at the end.
 */
export class KicadContour {
    /** Contours that reach less far into each other in millimeters only touch. */
    static #TOUCH_MM = 0.01

    /**
     * Lists the lines of a contour that come close to an area.
     * @param {Point[]} points Points along the contour.
     * @param {Bounds} [area] Area, or nothing for all lines.
     * @returns {Point[][]} Start and end of each line.
     */
    static lines(points, area) {
        const near = KicadContour.#TOUCH_MM
        const lines = []
        for (let index = 1; index < points.length; index += 1) {
            const [first, second] = [points[index - 1], points[index]]
            if (
                area &&
                (Math.max(first.x, second.x) < area.minX - near ||
                    Math.min(first.x, second.x) > area.maxX + near ||
                    Math.max(first.y, second.y) < area.minY - near ||
                    Math.min(first.y, second.y) > area.maxY + near)
            ) {
                continue
            }
            lines.push([first, second])
        }
        return lines
    }

    /**
     * Lists where a line meets a contour.
     * @param {Point} start Start of the line.
     * @param {Point} end End of the line.
     * @param {Point[][]} lines Lines of the contour.
     * @returns {number[]} Parts of the line, in their order.
     */
    static crossings(start, end, lines) {
        const [dx, dy] = [end.x - start.x, end.y - start.y]
        const box = KicadContour.bounds([start, end])
        const parts = []
        for (const [first, second] of lines) {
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
     * @param {Point[][]} lines Lines of the contour.
     * @returns {boolean}
     */
    static isOnEdge({ x, y }, lines) {
        const near = KicadContour.#TOUCH_MM
        for (const [first, second] of lines) {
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
    static contains(points, { x, y }) {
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
    static overlap(first, second) {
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
    static bounds(points) {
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
