// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'
import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadBoardEdgeJoiner } from './KicadBoardEdgeJoiner.mjs'
import { KicadSchematicBezier } from './KicadSchematicBezier.mjs'

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ type: string, strokeWidth?: number, holeOf?: string }} Shape Parsed shape on Edge.Cuts, with the points of its type and the part that it is a hole of.
 * @typedef {{ shapes: Shape[], isClosed: boolean, points: Point[], area: number, holeOf?: string }} Contour Shapes that meet at their ends, points along them, the area within them, and the part that they are a hole of.
 */

/**
 * Tells which contours the shapes on Edge.Cuts form.
 */
export class KicadBoardEdge {
    /**
     * Gaps that are closed, one size after the other. KiCad closes only the
     * first one, but slightly larger ones are hardly meant either.
     */
    static #GAPS_MM = [KicadBoardEdgeJoiner.MAX_GAP_MM, 0.35]

    /** Part by which two contours may differ and still be the same one. */
    static #SAME = 0.01

    /** Points closer than this in millimeters differ by rounding only. */
    static #ROUNDING_MM = 1e-9

    /** Largest angle between two points along a round shape. */
    static #STEP_DEGREES = 2

    /** An arc that ends this close to its furthest point reaches no further. */
    static #BESIDE_DEGREES = 0.1

    /**
     * Tells whether a drawing cuts the board. As in KiCad, texts, dimensions,
     * and areas on the layer do not.
     * @param {object} outline Drawing on Edge.Cuts.
     * @returns {boolean}
     */
    static isCut(outline) {
        const points = KicadBoardEdge.#definingPoints(outline)
        return points.length > 0 && points.every(KicadBoardEdge.#isPoint)
    }

    /**
     * Lists the shapes that cut the board. One that repeats another one is left
     * out, and an arc back to its start is a circle.
     * @param {object[]} outlines Drawings on Edge.Cuts.
     * @returns {Shape[]}
     */
    static shapes(outlines) {
        const shapes = new Map()
        for (const outline of Array.isArray(outlines) ? outlines : []) {
            if (!KicadBoardEdge.isCut(outline)) continue

            const shape = KicadBoardEdge.#withCircle(outline)
            const places = KicadBoardEdge.#definingPoints(shape)
                .map(({ x, y }) => `${x.toFixed(3)},${y.toFixed(3)}`)
                .sort()
            const key = [shape.type, shape.radius, ...places].join(' ')
            // A hole of a part does not take the edge of the board away.
            if (!shapes.has(key) || (shapes.get(key).holeOf && !shape.holeOf)) {
                shapes.set(key, shape)
            }
        }
        return [...shapes.values()]
    }

    /**
     * Lists points that tell how far the edge reaches.
     * @param {object[]} outlines Drawings on Edge.Cuts.
     * @returns {Point[]}
     */
    static reach(outlines) {
        return KicadBoardEdge.shapes(outlines).flatMap((shape) =>
            shape.type === 'arc'
                ? [shape.start, shape.end, ...KicadBoardEdge.#extremes(shape)]
                : KicadBoardEdge.#pointsAlong(shape)
        )
    }

    /**
     * Joins the shapes that cut the board into contours. All shapes of a
     * contour run in the same direction, and each one starts exactly where the
     * one before it ends.
     * @param {object[]} outlines Drawings on Edge.Cuts.
     * @returns {Contour[]}
     */
    static contours(outlines) {
        const shapes = KicadBoardEdge.shapes(outlines)
        const isWhole = ({ type }) => type === 'circle' || type === 'polygon'
        const closed = []
        let open = shapes
            .filter((shape) => !isWhole(shape))
            .map((shape) => KicadBoardEdge.#contour([shape], false))

        for (const gap of KicadBoardEdge.#GAPS_MM) {
            const joined = KicadBoardEdgeJoiner.join(open, gap).map(
                KicadBoardEdge.#joinedContour
            )
            closed.push(...joined.filter(({ isClosed }) => isClosed))
            open = joined.filter(({ isClosed }) => !isClosed)
        }

        return [
            ...closed,
            ...open,
            ...shapes
                .filter(isWhole)
                .map((shape) => KicadBoardEdge.#contour([shape], true))
        ]
    }

    /**
     * Tells which part the pieces of a contour are a hole of.
     * @param {{ holeOf?: string }[]} pieces Pieces of the contour.
     * @returns {string | undefined} Nothing when the board or another part has a share in it.
     */
    static partOf(pieces) {
        const part = pieces[0]?.holeOf
        return pieces.every(({ holeOf }) => holeOf === part) ? part : undefined
    }

    /**
     * Sorts contours by size and leaves out those that repeat a larger one, for
     * example when a part brings along the edge that the board draws as well.
     * @template {{ points: Point[], area: number }} T
     * @param {T[]} contours Contours.
     * @returns {T[]} The largest contour comes first, holes of parts come last.
     */
    static distinct(contours) {
        const kept = []
        // The edge of the board stays when a hole of a part repeats it.
        for (const contour of [...contours].sort(
            (first, second) =>
                Number(Boolean(first.holeOf)) -
                    Number(Boolean(second.holeOf)) || second.area - first.area
        )) {
            const { area } = contour
            // Loose lines surround nothing, whatever their number.
            const place = area ? KicadBoardEdge.#place(contour.points) : null
            if (!place || !KicadBoardEdge.#isRepeated({ area, place }, kept)) {
                kept.push({ contour, area, place, holeOf: contour.holeOf })
            }
        }
        return kept.map(({ contour }) => contour)
    }

    /**
     * Follows a contour in short steps, so that points can be compared with it.
     * @param {Contour} contour Contour.
     * @returns {{ points: Point[], isClosed: true, holeOf?: string }} Points with the first one repeated at the end.
     */
    static outlined({ shapes, holeOf }) {
        const points = shapes.flatMap(KicadBoardEdge.#steps)
        return { points: [...points, points[0]], isClosed: true, holeOf }
    }

    /**
     * Computes the area within a contour.
     * @param {Point[]} points Points along the contour.
     * @returns {number}
     */
    static area(points) {
        let area = 0
        for (let index = 0; index < points.length; index += 1) {
            const current = points[index]
            const next = points[(index + 1) % points.length]
            area += current.x * next.y - next.x * current.y
        }
        return Math.abs(area / 2)
    }

    /**
     * Tells whether one of several larger contours surrounds the same area.
     * @param {{ area: number, place: number[] }} contour Contour.
     * @param {{ area: number, place: number[], holeOf?: string }[]} larger Larger contours, sorted by size, and holes of parts after them.
     * @returns {boolean}
     */
    static #isRepeated({ area, place }, larger) {
        for (let index = larger.length - 1; index >= 0; index -= 1) {
            const other = larger[index]
            if (area < other.area * (1 - KicadBoardEdge.#SAME)) {
                // Holes of parts come last, whatever their size.
                if (other.holeOf) continue
                return false
            }

            const [minX, minY, maxX, maxY] = other.place
            const room =
                Math.max(maxX - minX, maxY - minY) * KicadBoardEdge.#SAME
            if (
                place.every(
                    (value, axis) => Math.abs(value - other.place[axis]) <= room
                )
            ) {
                return true
            }
        }
        return false
    }

    /**
     * Tells where a contour lies.
     * @param {Point[]} points Points along the contour.
     * @returns {number[]} Smallest and largest coordinates and the center of the area.
     */
    static #place(points) {
        const { minX, minY, maxX, maxY } = Geometry.boundsFromPoints(points)
        let area = 0
        let x = 0
        let y = 0
        for (let index = 0; index < points.length; index += 1) {
            const current = points[index]
            const next = points[(index + 1) % points.length]
            const part =
                (current.x - minX) * (next.y - minY) -
                (next.x - minX) * (current.y - minY)
            area += 3 * part
            x += (current.x + next.x - 2 * minX) * part
            y += (current.y + next.y - 2 * minY) * part
        }
        return [minX, minY, maxX, maxY, minX + x / area, minY + y / area]
    }

    /**
     * Builds the contour of a chain of contours.
     * @param {{ links: { piece: Contour, isReversed: boolean }[], isClosed: boolean }} chain Chain.
     * @returns {Contour & { start: Point, end: Point }}
     */
    static #joinedContour({ links, isClosed }) {
        const run = links.flatMap(({ piece, isReversed }) =>
            isReversed
                ? piece.shapes.map(KicadBoardEdge.#turn).reverse()
                : piece.shapes
        )
        const [first] = KicadBoardEdge.#ends(run[0])
        let start = first
        const shapes = run.map((shape, index) => {
            const isLast = index === run.length - 1
            const end =
                isLast && isClosed ? first : KicadBoardEdge.#ends(shape)[1]
            const joined = KicadBoardEdge.#withEnds(shape, start, end)
            start = end
            return joined
        })
        // Closing the gap of a single arc makes it a circle.
        const [only, ...others] = shapes
        return KicadBoardEdge.#contour(
            others.length ? shapes : [KicadBoardEdge.#withCircle(only)],
            isClosed
        )
    }

    /**
     * Describes shapes that meet as a contour.
     * @param {Shape[]} shapes Shapes in their order.
     * @param {boolean} isClosed Whether the last one ends where the first one starts.
     * @returns {Contour & { start: Point, end: Point }}
     */
    static #contour(shapes, isClosed) {
        const points = shapes.flatMap(KicadBoardEdge.#pointsAlong)
        const { type, radius } = shapes[0]
        const holeOf = KicadBoardEdge.partOf(shapes)
        return {
            ...(holeOf && { holeOf }),
            shapes,
            isClosed,
            points,
            area:
                type === 'circle'
                    ? Math.PI * radius ** 2
                    : KicadBoardEdge.area(points),
            start: KicadBoardEdge.#ends(shapes[0])[0],
            end: KicadBoardEdge.#ends(shapes.at(-1))[1]
        }
    }

    /**
     * Returns the points that define a shape that cuts the board.
     * @param {object} outline Drawing on Edge.Cuts.
     * @returns {Point[]} Empty for all other drawings.
     */
    static #definingPoints(outline) {
        const { type, start, mid, end, center, radius, points } = outline || {}
        if (type === 'line') return [start, end]
        if (type === 'arc') return [start, mid, end]
        if (type === 'circle') return radius > 0 ? [center] : []
        if (type === 'curve') return points?.length > 1 ? points : []
        if (type === 'polygon') return points?.length > 2 ? points : []
        return []
    }

    /**
     * Lists points along a shape. A circle has only those at its four sides.
     * @param {Shape} shape Shape.
     * @returns {Point[]}
     */
    static #pointsAlong({ type, start, mid, end, center, radius, points }) {
        if (type === 'line') return [start, end]
        if (type === 'arc') {
            return KicadArcGeometry.toPolyline(start, mid, end, {
                maxSegmentDegrees: 5
            })
        }
        if (type === 'curve') return KicadSchematicBezier.points(points)
        if (type === 'polygon') return points
        return [
            { x: center.x + radius, y: center.y },
            { x: center.x, y: center.y + radius },
            { x: center.x - radius, y: center.y },
            { x: center.x, y: center.y - radius }
        ]
    }

    /**
     * Lists points along a shape, close to each other where it is round.
     * @param {Shape} shape Shape.
     * @returns {Point[]}
     */
    static #steps(shape) {
        if (shape.type !== 'arc' && shape.type !== 'circle') {
            return KicadBoardEdge.#pointsAlong(shape)
        }
        const { start, mid, end } =
            shape.type === 'arc' ? shape : KicadBoardEdge.#roundTrip(shape)
        return KicadArcGeometry.toPolyline(start, mid, end, {
            maxSegmentDegrees: KicadBoardEdge.#STEP_DEGREES
        })
    }

    /**
     * Describes a circle as an arc back to its start.
     * @param {Shape} circle Circle.
     * @returns {{ start: Point, mid: Point, end: Point }}
     */
    static #roundTrip({ center: { x, y }, radius }) {
        const start = { x: x - radius, y }
        return { start, mid: { x: x + radius, y }, end: start }
    }

    /**
     * Returns the points between the ends of an arc where it reaches furthest
     * to a side.
     * @param {Shape} arc Arc.
     * @returns {Point[]}
     */
    static #extremes({ start, mid, end }) {
        const arc = KicadArcGeometry.fromThreePoints(start, mid, end)
        if (!arc) return [mid]

        const { center, radius, startAngle, sweepAngle } = arc
        return KicadBoardEdge.#pointsAlong({ type: 'circle', center, radius })
            .map((point, quarter) => ({ point, angle: quarter * 90 }))
            .filter(({ angle }) => {
                const turn = (angle - startAngle) * Math.sign(sweepAngle)
                const way = ((turn % 360) + 360) % 360
                return (
                    way > KicadBoardEdge.#BESIDE_DEGREES &&
                    way < Math.abs(sweepAngle) - KicadBoardEdge.#BESIDE_DEGREES
                )
            })
            .map(({ point }) => point)
    }

    /**
     * Turns an arc that ends where it starts into a circle, with `mid` on the
     * far side.
     * @param {Shape} shape Shape.
     * @returns {Shape}
     */
    static #withCircle(shape) {
        const { type, start, mid, end } = shape
        const radius = type === 'arc' ? Geometry.distance(start, mid) / 2 : 0
        const isCircle =
            radius > KicadBoardEdge.#ROUNDING_MM &&
            Geometry.distance(start, end) < KicadBoardEdge.#ROUNDING_MM
        if (!isCircle) return shape

        const center = { x: (start.x + mid.x) / 2, y: (start.y + mid.y) / 2 }
        return { ...shape, type: 'circle', center, radius }
    }

    /**
     * Returns the ends of an open shape.
     * @param {Shape} shape Line, arc, or curve.
     * @returns {Point[]}
     */
    static #ends({ type, start, end, points }) {
        return type === 'curve' ? [points[0], points.at(-1)] : [start, end]
    }

    /**
     * Moves the ends of an open shape.
     * @param {Shape} shape Line, arc, or curve.
     * @param {Point} start New start.
     * @param {Point} end New end.
     * @returns {Shape}
     */
    static #withEnds(shape, start, end) {
        return shape.type === 'curve'
            ? { ...shape, points: [start, ...shape.points.slice(1, -1), end] }
            : { ...shape, start, end }
    }

    /**
     * Turns an open shape around.
     * @param {Shape} shape Line, arc, or curve.
     * @returns {Shape}
     */
    static #turn(shape) {
        return shape.type === 'curve'
            ? { ...shape, points: [...shape.points].reverse() }
            : { ...shape, start: shape.end, end: shape.start }
    }

    /**
     * Tells whether a point has a place.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static #isPoint(point) {
        return Number.isFinite(point?.x) && Number.isFinite(point?.y)
    }
}
