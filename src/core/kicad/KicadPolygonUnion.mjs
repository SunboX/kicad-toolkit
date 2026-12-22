// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Steps of a millimeter. Files of KiCad count in steps a hundred times as wide. */
const STEPS = 1e8

/** Smaller areas are leftovers of rounding, in square steps. */
const SLIVER = STEPS * STEPS * 1e-6

/** A corner this near to the line through its neighbors is none, in steps. */
const STRAIGHT = STEPS * 1.5e-6

/** Distance beside a side at which its two faces are looked at, in steps. */
const LOOK = 3

/**
 * A point. Counted in steps, it can carry the name of its place.
 * @typedef {{ x: number, y: number, key?: string }} Point
 */

/**
 * A straight side, with the points at which others cut it. Sides that are known
 * have been compared with each other already.
 * @typedef {{ from: Point, to: Point, minX: number, minY: number, maxX: number, maxY: number, cuts: Point[], isKnown?: boolean }} Side
 */

/**
 * Joins areas that overlap, touch, or share sides.
 */
export class KicadPolygonUnion {
    /**
     * Joins areas of any form. Areas may cross themselves.
     * @param {Point[][]} polygons Areas in millimeters.
     * @returns {{ outlines: Point[][], holes: Point[][] }} Outlines, and the free areas that they enclose.
     */
    static unite(polygons) {
        const areas = polygons
            .map(KicadPolygonUnion.#area)
            .filter(({ points }) => points.length > 2)
        const parts = KicadPolygonUnion.#split(
            areas.flatMap(({ sides }) => sides)
        )
        const loops = KicadPolygonUnion.#loops(
            KicadPolygonUnion.#border(parts, areas)
        )
        const result = { outlines: [], holes: [] }
        for (const loop of loops) {
            const points = KicadPolygonUnion.#withoutStraightCorners(loop)
            const size = KicadPolygonUnion.signedArea(points)
            if (points.length < 3 || Math.abs(size) < SLIVER) continue
            result[size > 0 ? 'outlines' : 'holes'].push(
                points.map(({ x, y }) => ({ x: x / STEPS, y: y / STEPS }))
            )
        }
        return result
    }

    /**
     * Computes the size of an area.
     * @param {Point[]} points Outline.
     * @returns {number} Negative when the outline runs the other way round.
     */
    static signedArea(points) {
        return (
            points.reduce((sum, { x, y }, index) => {
                const next = points[(index + 1) % points.length]
                return sum + x * next.y - next.x * y
            }, 0) / 2
        )
    }

    /**
     * Returns whether an area contains a point.
     * @param {Point[]} points Outline.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static contains(points, { x, y }) {
        let turns = 0
        let a = points.at(-1)
        for (const b of points) {
            if (a.y > y !== b.y > y) {
                const side = (b.x - a.x) * (y - a.y) - (x - a.x) * (b.y - a.y)
                if (b.y > a.y && side > 0) turns += 1
                if (b.y <= a.y && side < 0) turns -= 1
            }
            a = b
        }
        return turns !== 0
    }

    /**
     * Counts an area in steps and lists its sides.
     * @param {Point[]} polygon Outline in millimeters.
     * @returns {{ points: Point[], sides: Side[], minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #area(polygon) {
        const points = polygon
            .map(({ x, y }) => ({
                x: Math.round(x * STEPS),
                y: Math.round(y * STEPS)
            }))
            .filter((point, index, all) => {
                const last = all[(index + all.length - 1) % all.length]
                return point.x !== last.x || point.y !== last.y
            })
        return {
            points,
            sides: points.map((from, index) => {
                const to = points[(index + 1) % points.length]
                return {
                    from,
                    to,
                    ...KicadPolygonUnion.#box([from, to]),
                    cuts: []
                }
            }),
            ...KicadPolygonUnion.#box(points)
        }
    }

    /**
     * Returns the box around points.
     * @param {Point[]} points Points.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #box(points) {
        const box = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (const { x, y } of points) {
            box.minX = Math.min(box.minX, x)
            box.minY = Math.min(box.minY, y)
            box.maxX = Math.max(box.maxX, x)
            box.maxY = Math.max(box.maxY, y)
        }
        return box
    }

    /**
     * Cuts all sides where they meet. Rounding a cut moves a side a little, so
     * the parts are cut again until none of them meets another one.
     * @param {Side[]} sides Sides.
     * @returns {Side[]} Parts, each place once.
     */
    static #split(sides) {
        let parts = sides
        for (let round = 0; round < 6; round += 1) {
            KicadPolygonUnion.#cutAll(parts)
            const isDone = parts.every(({ cuts }) => cuts.length === 0)
            const places = new Map()
            for (const part of parts.flatMap(KicadPolygonUnion.#pieces)) {
                const from = KicadPolygonUnion.#key(part.from)
                const to = KicadPolygonUnion.#key(part.to)
                places.set(from < to ? from + ' ' + to : to + ' ' + from, part)
            }
            parts = [...places.values()]
            if (isDone) break
        }
        return parts
    }

    /**
     * Notes the cuts of all sides that come near each other.
     * @param {Side[]} sides Sides.
     * @returns {void}
     */
    static #cutAll(sides) {
        const sorted = [...sides].sort((a, b) => a.minX - b.minX)
        sorted.forEach((a, index) => {
            for (let next = index + 1; next < sorted.length; next += 1) {
                const b = sorted[next]
                if (b.minX > a.maxX + 1) break
                if (b.minY > a.maxY + 1 || a.minY > b.maxY + 1) continue
                if (a.isKnown && b.isKnown) continue
                KicadPolygonUnion.#cut(a, b)
            }
        })
    }

    /**
     * Notes the points where two sides meet.
     * @param {Side} a First side.
     * @param {Side} b Second side.
     * @returns {void}
     */
    static #cut(a, b) {
        const touches = [
            KicadPolygonUnion.#cutAt(a, b.from),
            KicadPolygonUnion.#cutAt(a, b.to),
            KicadPolygonUnion.#cutAt(b, a.from),
            KicadPolygonUnion.#cutAt(b, a.to)
        ]
        if (touches.includes(true)) return

        const [ax, ay] = [a.to.x - a.from.x, a.to.y - a.from.y]
        const [bx, by] = [b.to.x - b.from.x, b.to.y - b.from.y]
        const [x, y] = [b.from.x - a.from.x, b.from.y - a.from.y]
        const cross = ax * by - ay * bx
        if (!cross) return
        const onA = (x * by - y * bx) / cross
        const onB = (x * ay - y * ax) / cross
        if (onA <= 0 || onA >= 1 || onB <= 0 || onB >= 1) return
        const point = {
            x: Math.round(a.from.x + ax * onA),
            y: Math.round(a.from.y + ay * onA)
        }
        a.cuts.push(point)
        b.cuts.push(point)
    }

    /**
     * Cuts a side at a point that lies on it.
     * @param {Side} side Side.
     * @param {Point} point Point.
     * @returns {boolean} Whether the point lies on the side or at its ends.
     */
    static #cutAt(side, point) {
        const { from, to } = side
        const [dx, dy] = [to.x - from.x, to.y - from.y]
        const [x, y] = [point.x - from.x, point.y - from.y]
        if (!(x || y) || (point.x === to.x && point.y === to.y)) return true
        const length = Math.hypot(dx, dy)
        const along = (x * dx + y * dy) / length
        if (along <= 0 || along >= length) return false
        if (Math.abs(x * dy - y * dx) / length > 0.75) return false
        side.cuts.push(point)
        return true
    }

    /**
     * Cuts one side into its pieces.
     * @param {Side} side Side with cuts.
     * @returns {Side[]}
     */
    static #pieces(side) {
        if (!side.cuts.length) {
            side.isKnown = true
            return [side]
        }
        const { from, to } = side
        const [dx, dy] = [to.x - from.x, to.y - from.y]
        const along = ({ x, y }) => (x - from.x) * dx + (y - from.y) * dy
        const points = [
            from,
            ...side.cuts.sort((a, b) => along(a) - along(b)),
            to
        ]
        return points.slice(1).flatMap((point, index) => {
            const start = points[index]
            if (start.x === point.x && start.y === point.y) return []
            return [
                {
                    from: start,
                    to: point,
                    ...KicadPolygonUnion.#box([start, point]),
                    cuts: []
                }
            ]
        })
    }

    /**
     * Keeps the parts that have an area on one side only, and lets them run so
     * that the area lies always on the same side.
     * @param {Side[]} parts Parts.
     * @param {{ points: Point[], minX: number, minY: number, maxX: number, maxY: number }[]} areas Areas.
     * @returns {{ from: Point, to: Point }[]}
     */
    static #border(parts, areas) {
        const isCovered = (point) =>
            areas.some(
                (area) =>
                    point.x >= area.minX &&
                    point.x <= area.maxX &&
                    point.y >= area.minY &&
                    point.y <= area.maxY &&
                    KicadPolygonUnion.contains(area.points, point)
            )
        return parts.flatMap(({ from, to }) => {
            const [dx, dy] = [to.x - from.x, to.y - from.y]
            const share = LOOK / Math.hypot(dx, dy)
            const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
            const left = isCovered({
                x: middle.x - dy * share,
                y: middle.y + dx * share
            })
            const right = isCovered({
                x: middle.x + dy * share,
                y: middle.y - dx * share
            })
            if (left === right) return []
            return [left ? { from, to } : { from: to, to: from }]
        })
    }

    /**
     * Joins parts to closed lines. Where several lines meet in one point, the
     * sharpest turn to the free side keeps areas apart that only touch there.
     * @param {{ from: Point, to: Point }[]} parts Parts.
     * @returns {Point[][]}
     */
    static #loops(parts) {
        const starts = new Map()
        for (const part of parts) {
            const key = KicadPolygonUnion.#key(part.from)
            starts.set(key, [...(starts.get(key) || []), part])
        }
        const loops = []
        for (const first of parts) {
            const loop = []
            const end = KicadPolygonUnion.#key(first.from)
            let part = first
            while (part && KicadPolygonUnion.#take(starts, part)) {
                loop.push(part.from)
                part =
                    KicadPolygonUnion.#key(part.to) === end
                        ? undefined
                        : KicadPolygonUnion.#next(starts, part)
            }
            if (loop.length > 2) loops.push(loop)
        }
        return loops
    }

    /**
     * Takes a part out of the parts that are left.
     * @param {Map<string, { from: Point, to: Point }[]>} starts Parts by their start.
     * @param {{ from: Point, to: Point }} part Part.
     * @returns {boolean} Whether the part was left.
     */
    static #take(starts, part) {
        const left = starts.get(KicadPolygonUnion.#key(part.from)) || []
        const index = left.indexOf(part)
        if (index < 0) return false
        left.splice(index, 1)
        return true
    }

    /**
     * Chooses the part that follows another one.
     * @param {Map<string, { from: Point, to: Point }[]>} starts Parts by their start.
     * @param {{ from: Point, to: Point }} part Part.
     * @returns {{ from: Point, to: Point } | undefined}
     */
    static #next(starts, { from, to }) {
        const left = starts.get(KicadPolygonUnion.#key(to)) || []
        if (left.length < 2) return left[0]
        const back = Math.atan2(from.y - to.y, from.x - to.x)
        const turn = (next) => {
            const angle = Math.atan2(next.to.y - to.y, next.to.x - to.x) - back
            return (angle + 4 * Math.PI) % (2 * Math.PI)
        }
        return left.reduce((best, next) =>
            turn(next) > turn(best) ? next : best
        )
    }

    /**
     * Leaves out corners that do not turn, which cuts leave behind.
     * @param {Point[]} loop Closed line.
     * @returns {Point[]}
     */
    static #withoutStraightCorners(loop) {
        const points = []
        const isStraight = (a, b, c) => {
            const [x, y] = [c.x - a.x, c.y - a.y]
            const distance =
                Math.abs((b.x - a.x) * y - (b.y - a.y) * x) / Math.hypot(x, y)
            const along = (b.x - a.x) * x + (b.y - a.y) * y
            return distance <= STRAIGHT && along > 0 && along < x * x + y * y
        }
        for (const point of loop) {
            while (
                points.length > 1 &&
                isStraight(points.at(-2), points.at(-1), point)
            ) {
                points.pop()
            }
            points.push(point)
        }
        while (
            points.length > 3 &&
            isStraight(points.at(-2), points.at(-1), points[0])
        ) {
            points.pop()
        }
        while (
            points.length > 3 &&
            isStraight(points.at(-1), points[0], points[1])
        ) {
            points.shift()
        }
        return points
    }

    /**
     * Names a place.
     * @param {Point} point Point in steps.
     * @returns {string}
     */
    static #key(point) {
        point.key ??= point.x + ',' + point.y
        return point.key
    }
}
