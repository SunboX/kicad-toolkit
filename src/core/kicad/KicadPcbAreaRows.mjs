// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadBoardOutlineBuilder } from './KicadBoardOutlineBuilder.mjs'

/** Distance in millimeters below which two points are the same. */
const SAME = 1e-6

/** Outer points of the areas whose rows hold no edges. */
const POINTS = new WeakMap()

/**
 * Builds the rows of the filled areas on a board. Their edges are most of what
 * a large board consists of. Drawings do not need them, since they take the
 * points of the parsed board.
 */
export class KicadPcbAreaRows {
    /**
     * Builds the row of one area.
     * @param {Record<string, any>} zone Area of the parsed board.
     * @param {(value: number) => number} toMil Unit converter.
     * @param {boolean} hasEdges Whether the row holds the edges of the area.
     * @returns {Record<string, any>}
     */
    static build(zone, toMil, hasEdges) {
        const contours = zone.contours?.length
            ? zone.contours
            : [zone.points || []]
        const netIndex = Number(zone.netIndex)
        const row = {
            layer: zone.layer,
            ...(Number.isInteger(netIndex) ? { netIndex } : {}),
            netName: zone.netName || '',
            hatch: zone.hatch || {},
            connectPads: zone.connectPads || {},
            minThickness: zone.minThickness,
            fillPolicy: zone.fillPolicy || {}
        }
        if (!hasEdges) {
            POINTS.set(row, KicadPcbAreaRows.#open(contours[0]))
            return row
        }

        const edges = contours.map((points) =>
            KicadBoardOutlineBuilder.segmentsFromPoints(points, toMil)
        )
        return {
            ...row,
            // The outer edge is shared, so that a message holds it once.
            segments: edges[0],
            contours: edges.filter((entry) => entry.length > 0)
        }
    }

    /**
     * Returns the outer points of an area whose row holds no edges.
     * @param {object} row Row of the area.
     * @returns {{ x: number, y: number }[] | null} Points in millimeters as the file states them, the first one only once. `null` for all other rows.
     */
    static points(row) {
        return POINTS.get(row) || null
    }

    /**
     * Tells whether a row describes an area at all.
     * @param {Record<string, any>} row Row of an area or of the board outline.
     * @returns {boolean}
     */
    static isFilled(row) {
        return (KicadPcbAreaRows.points(row) || row.segments).length > 0
    }

    /**
     * Leaves the edges out of finished rows. The outline of the board keeps
     * its own.
     * @param {Record<string, any>[]} rows Rows of a native model.
     * @returns {Record<string, any>[]}
     */
    static withoutEdges(rows) {
        return rows.map((row) => {
            if (!row?.contours) return row
            const { segments, contours, ...rest } = row

            return rest
        })
    }

    /**
     * Drops a last point that repeats the first one.
     * @param {{ x: number, y: number }[]} points Points of a contour.
     * @returns {{ x: number, y: number }[]}
     */
    static #open(points) {
        const first = points[0]
        const last = points.at(-1)
        const isClosed =
            points.length > 1 &&
            Math.abs(first.x - last.x) < SAME &&
            Math.abs(first.y - last.y) < SAME

        return isClosed ? points.slice(0, -1) : points
    }
}

Object.freeze(KicadPcbAreaRows.prototype)
Object.freeze(KicadPcbAreaRows)
