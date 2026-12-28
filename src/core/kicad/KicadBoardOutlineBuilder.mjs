// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadBoardEdge } from './KicadBoardEdge.mjs'
import { KicadBoardEdgeJoiner } from './KicadBoardEdgeJoiner.mjs'
import { KicadBoardPieces } from './KicadBoardPieces.mjs'
import { KicadSchematicBezier } from './KicadSchematicBezier.mjs'

/**
 * Builds renderer-compatible board outline data from parsed KiCad outlines.
 */
export class KicadBoardOutlineBuilder {
    /**
     * Builds a normalized board outline. The size is that of everything in the
     * file, the segments are those of the largest board.
     * @param {object} board KiCad board.
     * @param {(value: number) => number} toMil Unit converter.
     * @returns {object}
     */
    static build(board, toMil) {
        const pieces = KicadBoardOutlineBuilder.#boards(board)
        const points =
            pieces[0]?.outline.points ||
            KicadBoardOutlineBuilder.#boundsPoints(board.bounds)
        const cutouts = new Set(pieces.flatMap(({ cutouts }) => cutouts))
        const bounds = board.bounds || {
            minX: 0,
            minY: 0,
            width: 1,
            height: 1
        }

        return {
            widthMil: toMil(bounds.width),
            heightMil: toMil(bounds.height),
            minX: toMil(bounds.minX),
            minY: toMil(bounds.minY),
            segments: KicadBoardOutlineBuilder.segmentsFromPoints(
                points,
                toMil
            ),
            cutouts: [...cutouts].map((contour) => ({
                points: contour.points.map((point) =>
                    KicadBoardOutlineBuilder.#toMilPoint(point, toMil)
                )
            }))
        }
    }

    /**
     * Builds the outline of each board in a file that holds several ones.
     * @param {object} board KiCad board.
     * @param {(value: number) => number} toMil Unit converter.
     * @returns {object[]} Outlines with their own size and cutouts, the largest board first. Empty for a single board.
     */
    static pieces(board, toMil) {
        const pieces = KicadBoardOutlineBuilder.#boards(board)
        if (pieces.length < 2) return []

        return pieces.map(({ outline, cutouts }) => {
            const { minX, minY, width, height } =
                KicadBoardOutlineBuilder.#pointBounds(outline.points)
            return {
                widthMil: toMil(width),
                heightMil: toMil(height),
                minX: toMil(minX),
                minY: toMil(minY),
                segments: KicadBoardOutlineBuilder.segmentsFromPoints(
                    outline.points,
                    toMil
                ),
                cutouts: cutouts.map(({ points }) => ({
                    points: points.map((point) =>
                        KicadBoardOutlineBuilder.#toMilPoint(point, toMil)
                    )
                }))
            }
        })
    }

    /**
     * Groups the contours of the edge by board.
     * @param {object} board KiCad board.
     * @returns {{ outline: { points: { x: number, y: number }[] }, cutouts: { points: { x: number, y: number }[] }[] }[]}
     */
    static #boards(board) {
        const contours = KicadBoardOutlineBuilder.#outlineContours(
            board?.outlines || []
        )
        // Holes of parts are no edge. Without one the board reaches around all.
        if (contours.length && contours.every(({ holeOf }) => holeOf)) {
            contours.unshift(
                KicadBoardOutlineBuilder.#closedContour(
                    KicadBoardOutlineBuilder.#boundsPoints(board.bounds)
                )
            )
        }
        return KicadBoardPieces.of(contours)
    }

    /**
     * Measures the box around points.
     * @param {{ x: number, y: number }[]} points Points.
     * @returns {{ minX: number, minY: number, width: number, height: number }}
     */
    static #pointBounds(points) {
        const [minX, minY, maxX, maxY] = points.reduce(
            (box, { x, y }) => [
                Math.min(box[0], x),
                Math.min(box[1], y),
                Math.max(box[2], x),
                Math.max(box[3], y)
            ],
            [Infinity, Infinity, -Infinity, -Infinity]
        )
        return { minX, minY, width: maxX - minX, height: maxY - minY }
    }

    /**
     * Builds mil segments from KiCad points.
     * @param {{ x: number, y: number }[]} points Points.
     * @param {(value: number) => number} toMil Unit converter.
     * @returns {object[]}
     */
    static segmentsFromPoints(points, toMil) {
        const segments = []
        const contourPoints =
            KicadBoardOutlineBuilder.#removeClosingPoint(points)
        for (let index = 0; index < contourPoints.length; index += 1) {
            const start = contourPoints[index]
            const end = contourPoints[(index + 1) % contourPoints.length]
            if (!start || !end) continue
            segments.push({
                type: 'line',
                x1: toMil(start.x),
                y1: toMil(start.y),
                x2: toMil(end.x),
                y2: toMil(end.y)
            })
        }
        return segments
    }

    /**
     * Builds ordered outline contours from Edge.Cuts primitives.
     * @param {object[]} outlines Outline primitives.
     * @returns {{ points: { x: number, y: number }[], isClosed: boolean, area: number, holeOf?: string }[]}
     */
    static #outlineContours(outlines) {
        const directContours = []
        const lineSegments = []

        for (const outline of KicadBoardEdge.shapes(outlines)) {
            const directContour =
                KicadBoardOutlineBuilder.#directContour(outline)
            if (directContour) {
                directContours.push({
                    ...directContour,
                    isClosed: true,
                    holeOf: outline.holeOf
                })
                continue
            }

            const segment = KicadBoardOutlineBuilder.#outlineSegment(outline)
            if (segment) {
                lineSegments.push({ ...segment, holeOf: outline.holeOf })
            }
        }

        return KicadBoardEdge.distinct(
            [
                ...directContours,
                ...KicadBoardOutlineBuilder.#lineContours(lineSegments)
            ]
                .filter((contour) => contour.points.length >= 4)
                .map((contour) => ({
                    ...contour,
                    area: KicadBoardEdge.area(contour.points)
                }))
        )
    }

    /**
     * Builds closed contours from unordered line segments.
     * @param {{ start: object, end: object }[]} segments Line segments.
     * @returns {{ points: { x: number, y: number }[], isClosed: boolean }[]}
     */
    static #lineContours(segments) {
        return KicadBoardEdgeJoiner.join(segments).map(
            ({ links, isClosed }) => {
                const points = links.flatMap(({ piece, isReversed }, index) => {
                    const run = isReversed
                        ? [...piece.points].reverse()
                        : piece.points
                    return index ? run.slice(1) : run
                })
                if (isClosed) points[points.length - 1] = points[0]
                return {
                    ...KicadBoardOutlineBuilder.#closedContour(points),
                    isClosed,
                    holeOf: KicadBoardEdge.partOf(
                        links.map(({ piece }) => piece)
                    )
                }
            }
        )
    }

    /**
     * Returns a closed contour for self-contained outline primitives.
     * @param {object} outline Outline primitive.
     * @returns {{ points: { x: number, y: number }[] } | null}
     */
    static #directContour(outline) {
        if (
            outline?.type !== 'curve' &&
            Array.isArray(outline?.points) &&
            outline.points.length >= 3
        ) {
            return KicadBoardOutlineBuilder.#closedContour(outline.points)
        }

        if (outline?.type === 'circle' && outline.center) {
            return KicadBoardOutlineBuilder.#closedContour(
                KicadBoardOutlineBuilder.#circlePoints(outline)
            )
        }

        return null
    }

    /**
     * Returns a segment for outline primitives that must be stitched.
     * @param {object} outline Outline primitive.
     * @returns {{ start: object, end: object, points: object[] } | null}
     */
    static #outlineSegment(outline) {
        if (outline?.type === 'line' && outline.start && outline.end) {
            return KicadBoardOutlineBuilder.#segmentFromPoints([
                outline.start,
                outline.end
            ])
        }

        if (
            outline?.type === 'arc' &&
            outline.start &&
            outline.mid &&
            outline.end
        ) {
            return KicadBoardOutlineBuilder.#segmentFromPoints(
                KicadArcGeometry.toPolyline(
                    outline.start,
                    outline.mid,
                    outline.end,
                    { maxSegmentDegrees: 10 }
                )
            )
        }

        if (outline?.type === 'curve' && Array.isArray(outline.points)) {
            return KicadBoardOutlineBuilder.#segmentFromPoints(
                KicadSchematicBezier.points(outline.points)
            )
        }

        return null
    }

    /**
     * Builds a segment from a polyline point list.
     * @param {object[]} points Polyline points.
     * @returns {{ start: object, end: object, points: object[] } | null}
     */
    static #segmentFromPoints(points) {
        const normalized = (points || []).map(
            KicadBoardOutlineBuilder.#pointObject
        )
        if (normalized.length < 2) return null

        return {
            start: normalized[0],
            end: normalized[normalized.length - 1],
            points: normalized
        }
    }

    /**
     * Samples a circle as a deterministic closed contour.
     * @param {object} outline Circle primitive.
     * @returns {{ x: number, y: number }[]}
     */
    static #circlePoints(outline) {
        const center = KicadBoardOutlineBuilder.#pointObject(outline.center)
        const radius = Number(outline.radius || 0)
        const segments = 32

        return Array.from({ length: segments }, (_, index) => {
            const angle = (Math.PI * 2 * index) / segments
            return {
                x: center.x + Math.cos(angle) * radius,
                y: center.y + Math.sin(angle) * radius
            }
        })
    }

    /**
     * Returns a closed contour point list.
     * @param {object[]} points Points.
     * @returns {{ points: { x: number, y: number }[] }}
     */
    static #closedContour(points) {
        const normalized = (points || []).map(
            KicadBoardOutlineBuilder.#pointObject
        )
        const openPoints =
            KicadBoardOutlineBuilder.#removeClosingPoint(normalized)
        if (!openPoints.length) return { points: [] }
        return {
            points: [
                ...openPoints,
                KicadBoardOutlineBuilder.#pointObject(openPoints[0])
            ]
        }
    }

    /**
     * Drops a duplicated closing point from a contour.
     * @param {object[]} points Points.
     * @returns {object[]}
     */
    static #removeClosingPoint(points) {
        if (points.length < 2) return points
        const first = points[0]
        const last = points[points.length - 1]
        return KicadBoardOutlineBuilder.#pointsMatch(first, last)
            ? points.slice(0, -1)
            : points
    }

    /**
     * Returns true when two board-space points match.
     * @param {object} first First point.
     * @param {object} second Second point.
     * @returns {boolean}
     */
    static #pointsMatch(first, second) {
        return (
            Math.abs(Number(first?.x || 0) - Number(second?.x || 0)) < 1e-6 &&
            Math.abs(Number(first?.y || 0) - Number(second?.y || 0)) < 1e-6
        )
    }

    /**
     * Builds a numeric point object.
     * @param {object} point Source point.
     * @returns {{ x: number, y: number }}
     */
    static #pointObject(point) {
        return {
            x: Number(point?.x || 0),
            y: Number(point?.y || 0)
        }
    }

    /**
     * Converts a board-space millimeter point to mils.
     * @param {object} point Source point.
     * @param {(value: number) => number} toMil Unit converter.
     * @returns {{ x: number, y: number }}
     */
    static #toMilPoint(point, toMil) {
        return {
            x: toMil(point?.x || 0),
            y: toMil(point?.y || 0)
        }
    }

    /**
     * Returns rectangle points from bounds.
     * @param {object} bounds Bounds.
     * @returns {{ x: number, y: number }[]}
     */
    static #boundsPoints(bounds) {
        const minX = Number(bounds?.minX || 0)
        const minY = Number(bounds?.minY || 0)
        const maxX = Number(bounds?.maxX || minX + 1)
        const maxY = Number(bounds?.maxY || minY + 1)
        return [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY }
        ]
    }
}
