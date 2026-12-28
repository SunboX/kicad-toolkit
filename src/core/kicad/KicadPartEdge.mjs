// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadBoardEdge } from './KicadBoardEdge.mjs'
import { KicadBoardPieces } from './KicadBoardPieces.mjs'
import { KicadContour } from './KicadContour.mjs'
import { KicadPcbPadParser } from './KicadPcbPadParser.mjs'

/**
 * Tells whether a part brings along a board or cuts holes into it.
 *
 * Both are drawn on Edge.Cuts. As in KiCad, a single outline around all pads of
 * the part is a board. Several outlines, or one with a pad beside it, are holes
 * for the part. They are no boards, even where nothing is around them.
 */
export class KicadPartEdge {
    /**
     * Tells whether a drawing is on the layer of the board edge.
     * @param {{ layer?: string }} drawing Drawing.
     * @returns {boolean}
     */
    static isEdge({ layer }) {
        return layer === 'Edge.Cuts'
    }

    /**
     * Lists all drawings on the edge of a file.
     * @param {object[]} drawings Drawings of the board itself.
     * @param {{ id: string, drawings: object[], pads: object[] }[]} parts Parts.
     * @returns {object[]} Drawings. Those of holes name their part in `holeOf`.
     */
    static collect(drawings, parts) {
        const own = drawings.filter(KicadPartEdge.isEdge)
        const all = [...own, ...parts.flatMap(KicadPartEdge.#ofPart)]
        const shapes = KicadBoardEdge.shapes(all)
        if (!shapes.length || shapes.some(({ holeOf }) => !holeOf)) return all

        // KiCad sees no board here. A single outline is still a good guess,
        // but several ones beside each other are holes.
        const edges = all.map(({ holeOf, ...edge }) => edge)
        return KicadPartEdge.#boards(edges).length === 1 ? edges : all
    }

    /**
     * Lists what a part draws on the edge.
     * @param {{ id: string, drawings: object[], pads: object[] }} part Part.
     * @returns {object[]} Drawings. Those of holes name the part.
     */
    static #ofPart({ id, drawings, pads }) {
        const edges = drawings.filter(KicadPartEdge.isEdge)
        return edges.length && KicadPartEdge.#cutsHoles(edges, pads)
            ? edges.map((edge) => ({ ...edge, holeOf: id }))
            : edges
    }

    /**
     * Groups the closed contours of an edge by board.
     * @param {object[]} edges Drawings on the edge.
     * @returns {{ outline: { points: object[] }, cutouts: { points: object[] }[] }[]}
     */
    static #boards(edges) {
        return KicadBoardPieces.of(
            KicadBoardEdge.distinct(
                KicadBoardEdge.contours(edges).filter(
                    ({ isClosed, area }) => isClosed && area
                )
            ).map(KicadBoardEdge.outlined)
        )
    }

    /**
     * Tells whether outlines are holes.
     * @param {object[]} edges Drawings on the edge.
     * @param {object[]} pads Pads of the part.
     * @returns {boolean}
     */
    static #cutsHoles(edges, pads) {
        const [board, ...others] = KicadPartEdge.#boards(edges)
        if (!board || others.length) return others.length > 0

        const { outline, cutouts } = board
        const lines = KicadContour.lines(outline.points)
        const isBoard = (point) =>
            KicadContour.isOnEdge(point, lines) ||
            (KicadContour.contains(outline.points, point) &&
                !cutouts.some(({ points }) =>
                    KicadContour.contains(points, point)
                ))
        // A pad may reach beyond the edge, as long as a part of it is within.
        return pads.some(
            (pad) =>
                ![pad, ...KicadPcbPadParser.pointsForPad(pad)].some(isBoard)
        )
    }
}
