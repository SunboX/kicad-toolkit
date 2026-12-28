// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'

/**
 * @typedef {{ minX: number, minY: number, maxX: number, maxY: number, width: number, height: number }} Bounds
 */

/**
 * Stands in for the board of a file whose edge surrounds nothing. KiCad has no
 * board there, but the parts need something to lie on.
 *
 * All views take it from here, so that it has the same size everywhere.
 */
export class KicadStandInBoard {
    /** Smallest area in square millimeters that a real board can have. */
    static MIN_AREA = 1e-6

    /** Room in millimeters around everything in the file. */
    static #MARGIN = 4

    /**
     * Measures the board around everything in a file.
     * @param {Bounds | null | undefined} bounds Bounds of everything.
     * @returns {Bounds}
     */
    static bounds(bounds) {
        return Geometry.expandBounds(
            bounds || Geometry.boundsFromPoints([]),
            KicadStandInBoard.#MARGIN
        )
    }

    /**
     * Lists the corners of the board around everything in a file.
     * @param {Bounds | null | undefined} bounds Bounds of everything.
     * @returns {{ x: number, y: number }[]}
     */
    static corners(bounds) {
        const { minX, minY, maxX, maxY } = KicadStandInBoard.bounds(bounds)
        return [
            { x: minX, y: minY },
            { x: maxX, y: minY },
            { x: maxX, y: maxY },
            { x: minX, y: maxY }
        ]
    }
}
