// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadContour } from './KicadContour.mjs'

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} Bounds
 * @typedef {{ points: Point[], isClosed?: boolean, holeOf?: string }} Contour Points along a contour, the first one repeated at the end, and the part that it is a hole of.
 */

/**
 * Tells which contours of a board edge are boards of their own and which ones
 * are cut out of them.
 *
 * As in KiCad, a file can hold several boards beside each other, and a cutout
 * can hold another board.
 */
export class KicadBoardPieces {
    /**
     * Groups contours by the board they belong to. A cutout that crosses
     * several boards belongs to each of them. A hole of a part that meets no
     * board belongs to none.
     * @template {Contour} T
     * @param {T[]} contours Contours, the largest one first.
     * @returns {{ outline: T, cutouts: T[] }[]} Boards, the largest one first.
     */
    static of(contours) {
        const pieces = []
        const placed = []
        // Holes of parts are cut out of what all other contours leave.
        for (const contour of [
            ...contours.filter(({ holeOf }) => !holeOf),
            ...contours.filter(({ holeOf }) => holeOf)
        ]) {
            const { points, holeOf } = contour
            const bounds = KicadContour.bounds(points)
            // A smaller one comes later, so the last one is the closest.
            const around = placed
                .filter((other) => !other.holeOf || other.holeOf === holeOf)
                .map((other) => ({
                    other,
                    ...KicadBoardPieces.#reach(points, bounds, other)
                }))
                .filter(({ isInside }) => isInside)
            const closest = around.at(-1)?.other
            // Something that crosses an edge takes a part of the board away.
            const isCut = around.some(({ isOutside }) => isOutside)
            const isPiece = KicadBoardPieces.#isPiece(
                contour,
                closest,
                isCut,
                pieces.length
            )

            let piece = closest?.piece
            if (isPiece) {
                piece = { outline: contour, cutouts: [] }
                pieces.push(piece)
            } else {
                // A slot can run across several boards.
                const boards = around
                    .filter(({ other }) => !other.isCutout)
                    .map(({ other }) => other.piece)
                if (!holeOf) piece ??= pieces[0]
                else if (closest?.isCutout) piece = undefined
                const cut = isCut ? boards : [piece].filter(Boolean)
                for (const { cutouts } of cut) cutouts.push(contour)
                piece = cut[0]
            }
            placed.push({ points, bounds, holeOf, piece, isCutout: !isPiece })
        }
        return pieces
    }

    /**
     * Tells whether a contour is the outline of a board.
     * @param {Contour} contour Contour.
     * @param {{ holeOf?: string, piece?: object, isCutout: boolean } | undefined} closest Closest contour around it.
     * @param {boolean} isCut Whether it crosses another contour.
     * @param {number} count Number of boards so far.
     * @returns {boolean}
     */
    static #isPiece({ isClosed, holeOf }, closest, isCut, count) {
        if (holeOf) {
            // Only what a hole leaves of the board in its middle is a board.
            const isLeft = closest?.holeOf && closest.isCutout && closest.piece
            return Boolean(isLeft) && !isCut
        }
        if (closest) return !isCut && closest.isCutout
        return isClosed !== false || !count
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
        if (!KicadContour.overlap(bounds, contour.bounds)) {
            return { isInside: false, isOutside: true }
        }
        const lines = KicadContour.lines(contour.points, bounds)
        // Without a line nearby all points are on the same side.
        if (!lines.length) {
            const isInside = KicadContour.contains(contour.points, points[0])
            return { isInside, isOutside: !isInside }
        }
        for (let index = 1; index < points.length; index += 1) {
            const [start, end] = [points[index - 1], points[index]]
            // Between two crossings a line stays on one side.
            const stops = [0, ...KicadContour.crossings(start, end, lines), 1]
            for (let stop = 1; stop < stops.length; stop += 1) {
                const part = (stops[stop - 1] + stops[stop]) / 2
                const middle = {
                    x: start.x + (end.x - start.x) * part,
                    y: start.y + (end.y - start.y) * part
                }
                if (KicadContour.isOnEdge(middle, lines)) continue
                const side = KicadContour.contains(contour.points, middle)
                reach[side ? 'isInside' : 'isOutside'] = true
                if (reach.isInside && reach.isOutside) return reach
            }
        }
        return reach
    }
}
