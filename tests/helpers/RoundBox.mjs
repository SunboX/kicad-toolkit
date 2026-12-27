// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'

/**
 * A box with round corners that outlines are measured against.
 *
 * It tells the distance of any point by a formula and shares no code with the
 * parser, so a wrong corner cannot pass unnoticed.
 */
export class RoundBox {
    #middle
    #size
    #radius
    #origin
    #turn

    /**
     * @param {number[]} corners Left, upper, right, and lower end, counted from the origin.
     * @param {number} radius Radius of the corners.
     * @param {{ x?: number, y?: number, turn?: number }} [place] Origin, and angle in degrees against the clock as seen on the screen.
     */
    constructor([left, top, right, bottom], radius, place = {}) {
        this.#middle = [(left + right) / 2, (top + bottom) / 2]
        this.#size = [right - left, bottom - top]
        this.#radius = radius
        this.#origin = [place.x || 0, place.y || 0]
        this.#turn = ((place.turn || 0) * Math.PI) / 180
    }

    /**
     * Tells how far a point lies from the outline.
     * @param {{ x: number, y: number }} point Point.
     * @returns {number}
     */
    distance({ x, y }) {
        const [dx, dy] = [x - this.#origin[0], y - this.#origin[1]]
        const [cosine, sine] = [Math.cos(this.#turn), Math.sin(this.#turn)]
        const local = [dx * cosine - dy * sine, dx * sine + dy * cosine]
        const [wide, high] = local.map(
            (value, axis) =>
                Math.abs(value - this.#middle[axis]) -
                this.#size[axis] / 2 +
                this.#radius
        )
        return Math.abs(
            Math.hypot(Math.max(wide, 0), Math.max(high, 0)) +
                Math.min(Math.max(wide, high), 0) -
                this.#radius
        )
    }

    /**
     * Checks the points around an area: all of them and the middles of the
     * lines between them lie on the outline, and the area is as large. Exported
     * files count in steps of 0.0001 mm.
     * @param {{ x: number, y: number }[]} points Points.
     * @returns {void}
     */
    check(points) {
        const last = points.at(-1)
        const isClosed = last.x === points[0].x && last.y === points[0].y
        const ring = isClosed ? points.slice(0, -1) : points
        const middles = ring.map(({ x, y }, index) => {
            const next = ring[(index + 1) % ring.length]
            return { x: (x + next.x) / 2, y: (y + next.y) / 2 }
        })
        const farthest = (list) =>
            Math.max(...list.map((point) => this.distance(point)))
        assert.ok(farthest(ring) < 1e-4, `${farthest(ring)} mm from the box`)
        assert.ok(farthest(middles) < 0.0055, `line ${farthest(middles)} mm`)

        const [width, height] = this.#size
        const area = Math.abs(
            ring.reduce((sum, { x, y }, index) => {
                const next = ring[(index + 1) % ring.length]
                return sum + (x * next.y - next.x * y) / 2
            }, 0)
        )
        const expected = width * height - (4 - Math.PI) * this.#radius ** 2
        assert.ok(Math.abs(area - expected) < 0.005 * expected, `area ${area}`)
    }
}
