// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbSlitOutline as SlitOutline } from './CircuitJsonKicadProjectPcbSlitOutline.mjs'
import { Geometry } from './Geometry.mjs'
import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadPolygonUnion } from './KicadPolygonUnion.mjs'

/** Straight pieces of round shapes stay this near to them, in millimeters. */
const ROUND_ERROR = 0.002

/** Pieces of a curve between two of its points. */
const CURVE_PIECES = 24

/** An anchor counts as covered if no more than this sticks out. */
const ANCHOR_TOLERANCE = 0.001

/** Points nearer to each other than this are one, in millimeters. */
const SAME_POINT = 1e-6

/** Share of the shorter side that KiCad cuts off if a pad states none. */
const CHAMFER_RATIO = 0.2

/** Largest share of the shorter side that a corner takes in KiCad. */
const MAX_CORNER_RATIO = 0.5

/**
 * Corners of a rectangle with the clock, by their names in KiCad, with the
 * directions that lead to them and the angle at which their curve starts.
 */
const RECTANGLE_CORNERS = [
    { name: 'top_left', x: -1, y: -1, angle: Math.PI },
    { name: 'top_right', x: 1, y: -1, angle: Math.PI * 1.5 },
    { name: 'bottom_right', x: 1, y: 1, angle: 0 },
    { name: 'bottom_left', x: -1, y: 1, angle: Math.PI / 2 }
]

/**
 * A point in millimeters.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * A piece of copper: a line drawn with a round pen, or an area with such a
 * line around it. One point stands for a disc.
 * @typedef {{ points: Point[], radius: number, isClosed?: boolean, isFilled?: boolean }} Piece
 */

/**
 * Tells which copper a pad with a form of its own has. It consists of the
 * anchor and of all shapes that the pad states.
 */
export class KicadPcbPadCopper {
    /** @type {WeakMap<object[], Point[]>} */
    static #outlines = new WeakMap()

    /**
     * Returns whether a pad has shapes of its own.
     * @param {object | undefined} pad Pad.
     * @returns {boolean}
     */
    static hasOwnShapes(pad) {
        return pad?.shape === 'custom' && pad.customPrimitives?.length > 0
    }

    /**
     * Lists the shapes that are copper.
     * @param {object | undefined} pad Pad.
     * @returns {object[]}
     */
    static shapes(pad) {
        return (
            Array.isArray(pad?.customPrimitives) ? pad.customPrimitives : []
        ).filter((shape) => !shape?.isTemplate)
    }

    /**
     * Returns the anchor of a pad. It is round unless the pad states otherwise.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {{ isRound: boolean, width: number, height: number } | null}
     */
    static anchor(pad) {
        const width = Number(pad?.width) || 0
        const height = Number(pad?.height) || width
        if (width <= 0 || height <= 0) return null
        return pad.options?.anchor === 'rect'
            ? { isRound: false, width, height }
            : { isRound: true, width, height: width }
    }

    /**
     * Returns the corners of a pad that is a trapezoid, in the frame of the pad
     * and in millimeters. The first value of `rect_delta` makes the left side
     * higher than the right one, the second one makes the lower side wider than
     * the upper one. A side without a length is one corner.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {Point[]} Corners, or an empty list for other pads.
     */
    static trapezoid(pad) {
        if (pad?.shape !== 'trapezoid') return []
        const x = (Number(pad.width) || 0) / 2
        const y = (Number(pad.height) || Number(pad.width) || 0) / 2
        if (x <= 0 || y <= 0) return []
        const higher = (Number(pad.rectDelta?.x) || 0) / 2
        const wider = (Number(pad.rectDelta?.y) || 0) / 2
        return KicadPcbPadCopper.#distinct([
            { x: wider - x, y: -y - higher },
            { x: x - wider, y: higher - y },
            { x: x + wider, y: y - higher },
            { x: -x - wider, y: y + higher }
        ])
    }

    /**
     * Returns the radius of the round corners of a rectangle. It is a share of
     * the shorter side and the same along both sides of a corner.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {number} Radius, or 0 for pads of another shape.
     */
    static cornerRadius(pad) {
        return pad?.shape === 'roundrect'
            ? KicadPcbPadCopper.#cornerLength(pad, pad.roundrectRatio)
            : 0
    }

    /**
     * Returns the corners of a rectangle with cut corners, in the frame of the
     * pad and in millimeters. The cut takes a share of the shorter side from
     * both sides of a corner. The other corners are round if the pad states so,
     * and curves consist of short straight lines.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {Point[]} Corners, or an empty list for other pads.
     */
    static chamfered(pad) {
        if (!pad?.chamfers?.length || pad.shape === 'custom') return []
        const width = Number(pad.width) || 0
        const height = Number(pad.height) || width
        if (Math.min(width, height) <= 0) return []
        const cuts = new Set(pad.chamfers.map(String))
        const cut = KicadPcbPadCopper.#cornerLength(
            pad,
            pad.chamferRatio ?? CHAMFER_RATIO
        )
        const radius = KicadPcbPadCopper.#cornerLength(pad, pad.roundrectRatio)
        const curveSteps =
            radius > 0 ? KicadPcbPadCopper.#corners(radius) / 4 : 1

        const [first, ...others] = RECTANGLE_CORNERS.flatMap((corner) => {
            // A cut is a curve of one step.
            const isCut = cuts.has(corner.name)
            const size = isCut ? cut : radius
            const steps = isCut ? 1 : curveSteps
            return Array.from({ length: steps + 1 }, (_, step) => {
                const angle = corner.angle + ((step / steps) * Math.PI) / 2
                return {
                    x: corner.x * (width / 2 - size) + size * Math.cos(angle),
                    y: corner.y * (height / 2 - size) + size * Math.sin(angle)
                }
            })
        })
        // The first point lies on the left side, the outline starts above.
        return KicadPcbPadCopper.#distinct([...others, first])
    }

    /**
     * Returns the outline of a pad whose shape is neither a plain rectangle nor
     * round, nor made of shapes of its own: a trapezoid or a rectangle with cut
     * corners. It is in the frame of the pad and in millimeters. Rectangles with
     * nothing but round corners have none, `cornerRadius` describes them.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {Point[]} Corners, or an empty list for other pads.
     */
    static polygon(pad) {
        const trapezoid = KicadPcbPadCopper.trapezoid(pad)
        return trapezoid.length ? trapezoid : KicadPcbPadCopper.chamfered(pad)
    }

    /**
     * Returns whether one of the areas of a pad covers its anchor.
     * @param {object} pad Pad in millimeters.
     * @returns {boolean}
     */
    static coversAnchor(pad) {
        const anchor = KicadPcbPadCopper.#anchorPiece(pad)
        return (
            !anchor ||
            KicadPcbPadCopper.shapes(pad).some(
                (shape) =>
                    (shape.type || 'polygon') === 'polygon' &&
                    shape.fill !== false &&
                    shape.points?.length > 2 &&
                    KicadPcbPadCopper.#covers(shape.points, anchor)
            )
        )
    }

    /**
     * Returns where the copper of a pad is on the board and how it is turned.
     * The place of the pad is the place of its hole. The offset that stands
     * beside the drill moves the copper away from it, in the frame of the pad,
     * also on pads without a hole.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {{ x: number, y: number, rotation: number }}
     */
    static place(pad) {
        const place = {
            x: Number(pad?.x) || 0,
            y: Number(pad?.y) || 0,
            rotation: Number(pad?.shapeRotation ?? pad?.rotation) || 0
        }
        const offset = {
            x: Number(pad?.drillOffset?.x) || 0,
            y: Number(pad?.drillOffset?.y) || 0
        }
        return offset.x || offset.y
            ? { ...place, ...Geometry.transformPoint(offset, place) }
            : place
    }

    /**
     * Builds the area that the copper of a pad takes on the board, piece by
     * piece. Unlike the outline it knows free areas and round lines exactly.
     * @param {object} pad Pad in millimeters.
     * @returns {{ kind: 'compound', parts: object[] }}
     */
    static geometry(pad) {
        const place = KicadPcbPadCopper.place(pad)
        return {
            kind: 'compound',
            parts: KicadPcbPadCopper.#pieces(pad).flatMap((piece) => {
                const points = piece.points.map((point) =>
                    Geometry.transformPoint(point, place)
                )
                return [
                    ...(piece.isFilled && points.length > 2
                        ? [Geometry.polygonGeometry(points)]
                        : []),
                    ...(piece.radius > 0
                        ? KicadPcbPadCopper.#sides({ ...piece, points }).map(
                              ([start, end]) =>
                                  Geometry.segmentGeometry(
                                      start,
                                      end,
                                      piece.radius
                                  )
                          )
                        : [])
                ]
            })
        }
    }

    /**
     * Builds one outline around all of the copper of a pad, in the frame of the
     * pad. Free areas inside and pieces apart from each other are joined with
     * the outline by slits and bridges that have no width.
     * @param {object} pad Pad. Its shapes are in millimeters.
     * @returns {Point[]} Outline, or an empty list for pads of a plain shape.
     */
    static outline(pad) {
        const shapes = KicadPcbPadCopper.shapes(pad)
        if (!pad?.customPrimitives?.length) {
            return KicadPcbPadCopper.polygon(pad?.kicadPad)
        }

        const known = KicadPcbPadCopper.#outlines.get(pad.customPrimitives)
        if (known) return known
        // Renderer models state places and sizes in their own unit, and the
        // pad of the file beside them.
        const anchor = KicadPcbPadCopper.#anchorPiece(pad.kicadPad)
        const outline =
            KicadPcbPadCopper.#soleArea(shapes, anchor) ||
            KicadPcbPadCopper.#joined(
                [anchor, ...shapes.map(KicadPcbPadCopper.#piece)].filter(
                    Boolean
                )
            )
        KicadPcbPadCopper.#outlines.set(pad.customPrimitives, outline)
        return outline
    }

    /**
     * Returns how much a corner takes from both sides of a rectangle.
     * @param {object} pad Pad in millimeters.
     * @param {number | undefined} ratio Share of the shorter side.
     * @returns {number}
     */
    static #cornerLength(pad, ratio) {
        const width = Number(pad.width) || 0
        const side = Math.min(width, Number(pad.height) || width)
        const share = Math.min(MAX_CORNER_RATIO, Number(ratio) || 0)
        return Math.max(0, side) * Math.max(0, share)
    }

    /**
     * Leaves out points that lie on the one before them.
     * @param {Point[]} points Points of a closed outline.
     * @returns {Point[]}
     */
    static #distinct(points) {
        return points.filter(
            (point, index) =>
                Geometry.distance(point, points.at(index - 1)) > SAME_POINT
        )
    }

    /**
     * Lists the pieces of copper in the frame of the pad.
     * @param {object} pad Pad in millimeters.
     * @returns {Piece[]}
     */
    static #pieces(pad) {
        return [
            KicadPcbPadCopper.#anchorPiece(pad),
            ...KicadPcbPadCopper.shapes(pad).map(KicadPcbPadCopper.#piece)
        ].filter(Boolean)
    }

    /**
     * Turns the anchor of a pad into a piece.
     * @param {object | undefined} pad Pad in millimeters.
     * @returns {Piece | null}
     */
    static #anchorPiece(pad) {
        const anchor = KicadPcbPadCopper.anchor(pad)
        if (!anchor) return null
        return anchor.isRound
            ? { points: [{ x: 0, y: 0 }], radius: anchor.width / 2 }
            : {
                  points: Geometry.rotatedRectanglePoints(anchor),
                  radius: 0,
                  isClosed: true,
                  isFilled: true
              }
    }

    /**
     * Turns a shape into a piece.
     * @param {object} shape Shape.
     * @returns {Piece | null}
     */
    static #piece(shape) {
        const radius = Math.max(0, Number(shape.strokeWidth) || 0) / 2
        const isFilled = shape.fill !== false
        if (shape.type === 'line') {
            return { points: [shape.start, shape.end], radius }
        }
        if (shape.type === 'circle') {
            const { center } = shape
            const size = Geometry.distance(center, shape.end)
            return isFilled
                ? { points: [center], radius: size + radius }
                : {
                      points: KicadPcbPadCopper.#circlePoints(center, size),
                      radius,
                      isClosed: true
                  }
        }
        if (shape.type === 'arc') {
            const { start, mid, end } = shape
            const size =
                KicadArcGeometry.fromThreePoints(start, mid, end)?.radius || 1
            return {
                points: KicadArcGeometry.toPolyline(start, mid, end, {
                    maxSegmentDegrees: 360 / KicadPcbPadCopper.#corners(size)
                }),
                radius
            }
        }
        const points = Array.isArray(shape.points) ? shape.points : []
        if (!points.length) return null
        return shape.type === 'curve'
            ? { points: KicadPcbPadCopper.#curvePoints(points), radius }
            : { points, radius, isClosed: true, isFilled }
    }

    /**
     * Follows a line of cubic curves. Points that are left over are joined by
     * straight lines, as in the drawing.
     * @param {Point[]} points Ends and control points.
     * @returns {Point[]}
     */
    static #curvePoints(points) {
        const line = [points[0]]
        let index = 1
        for (; index + 2 < points.length; index += 3) {
            const from = line.at(-1)
            const [a, b, to] = points.slice(index, index + 3)
            for (let step = 1; step <= CURVE_PIECES; step += 1) {
                const t = step / CURVE_PIECES
                const s = 1 - t
                const at = (axis) =>
                    s * s * s * from[axis] +
                    3 * s * s * t * a[axis] +
                    3 * s * t * t * b[axis] +
                    t * t * t * to[axis]
                line.push({ x: at('x'), y: at('y') })
            }
        }
        return [...line, ...points.slice(index)]
    }

    /**
     * Tells how many corners stand for a full circle.
     * @param {number} radius Radius.
     * @returns {number} A multiple of four.
     */
    static #corners(radius) {
        const step = Math.acos(Math.max(0, 1 - ROUND_ERROR / radius))
        return Math.min(180, Math.max(16, Math.ceil(Math.PI / step / 4) * 4))
    }

    /**
     * Returns the corners that stand for a circle.
     * @param {Point} center Center.
     * @param {number} radius Radius.
     * @returns {Point[]}
     */
    static #circlePoints(center, radius) {
        const count = KicadPcbPadCopper.#corners(radius)
        return Array.from({ length: count }, (_, index) => {
            const angle = (index / count) * 2 * Math.PI
            return {
                x: center.x + radius * Math.cos(angle),
                y: center.y + radius * Math.sin(angle)
            }
        })
    }

    /**
     * Lists the straight lines of a piece.
     * @param {Piece} piece Piece.
     * @returns {[Point, Point][]}
     */
    static #sides({ points, isClosed }) {
        if (points.length === 1) return [[points[0], points[0]]]
        const ends = isClosed
            ? [...points.slice(1), points[0]]
            : points.slice(1)
        return ends.map((end, index) => [points[index], end])
    }

    /**
     * Returns the area that a round pen covers on a straight line.
     * @param {[Point, Point]} side Ends of the line.
     * @param {number} radius Half of the width.
     * @returns {Point[]}
     */
    static #penArea([start, end], radius) {
        if (start.x === end.x && start.y === end.y) {
            return KicadPcbPadCopper.#circlePoints(start, radius)
        }
        const half = KicadPcbPadCopper.#corners(radius) / 2
        const angle = Math.atan2(end.y - start.y, end.x - start.x)
        return [
            [end, angle - Math.PI / 2],
            [start, angle + Math.PI / 2]
        ].flatMap(([center, from]) =>
            Array.from({ length: half + 1 }, (_, step) => ({
                x: center.x + radius * Math.cos(from + (step / half) * Math.PI),
                y: center.y + radius * Math.sin(from + (step / half) * Math.PI)
            }))
        )
    }

    /**
     * Returns the corners of a pad that is one area without a line around it,
     * the usual form, exactly as the file states them.
     * @param {object[]} shapes Shapes.
     * @param {Piece | null} anchor Anchor.
     * @returns {Point[] | null}
     */
    static #soleArea(shapes, anchor) {
        const [shape] = shapes
        if (
            shapes.length !== 1 ||
            (shape.type || 'polygon') !== 'polygon' ||
            shape.fill === false ||
            shape.strokeWidth > 0 ||
            !(shape.points?.length > 2)
        ) {
            return null
        }
        return !anchor || KicadPcbPadCopper.#covers(shape.points, anchor)
            ? shape.points
            : null
    }

    /**
     * Returns whether an area covers the anchor.
     * @param {Point[]} points Area.
     * @param {Piece} anchor Anchor.
     * @returns {boolean}
     */
    static #covers(points, anchor) {
        const area = Geometry.polygonGeometry(points)
        const corners = anchor.isFilled
            ? anchor.points
            : KicadPcbPadCopper.#circlePoints(anchor.points[0], anchor.radius)
        const center = { x: 0, y: 0 }
        const inner = corners.map(({ x, y }) => ({
            x: x * (1 - ANCHOR_TOLERANCE),
            y: y * (1 - ANCHOR_TOLERANCE)
        }))
        return (
            [center, ...corners].every(
                (corner) =>
                    Geometry.clearanceBetweenGeometries(
                        Geometry.circleGeometry(corner, 0),
                        area
                    ).clearance <= ANCHOR_TOLERANCE
            ) &&
            !points.some((point) => KicadPolygonUnion.contains(inner, point))
        )
    }

    /**
     * Joins pieces to one outline.
     * @param {Piece[]} pieces Pieces.
     * @returns {Point[]}
     */
    static #joined(pieces) {
        const { outlines, holes } = KicadPolygonUnion.unite(
            pieces.flatMap((piece) => [
                ...(piece.isFilled ? [piece.points] : []),
                ...(piece.radius > 0
                    ? KicadPcbPadCopper.#sides(piece).map((side) =>
                          KicadPcbPadCopper.#penArea(side, piece.radius)
                      )
                    : [])
            ])
        )
        const areas = outlines
            .sort(
                (a, b) =>
                    KicadPolygonUnion.signedArea(b) -
                    KicadPolygonUnion.signedArea(a)
            )
            .map((outline) => ({ outline, holes: [] }))
        for (const hole of holes) {
            // Areas can lie in holes of others, so the smallest one owns it.
            areas
                .findLast(({ outline }) =>
                    KicadPolygonUnion.contains(outline, hole[0])
                )
                ?.holes.push(hole)
        }
        const [first, ...others] = areas.map(({ outline, holes: inner }) =>
            SlitOutline.points(outline, inner)
        )
        return others.reduce(KicadPcbPadCopper.#bridged, first || [])
    }

    /**
     * Joins two areas by a bridge between their nearest corners.
     * @param {Point[]} first First outline.
     * @param {Point[]} second Second outline.
     * @returns {Point[]}
     */
    static #bridged(first, second) {
        let best = { distance: Infinity, from: 0, to: 0 }
        first.forEach((a, from) =>
            second.forEach((b, to) => {
                const distance = Geometry.distance(a, b)
                if (distance < best.distance) best = { distance, from, to }
            })
        )
        return [
            ...first.slice(0, best.from + 1),
            ...second.slice(best.to),
            ...second.slice(0, best.to + 1),
            ...first.slice(best.from)
        ]
    }
}
