// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const NO_PRIMITIVES = Object.freeze([])

/**
 * Finds the primitives of a footprint without walking over all primitives of
 * the board again for every footprint.
 */
export class KicadFootprintPrimitiveIndex {
    #primitivesById = new Map()

    /**
     * Groups the primitives of a board by every id that can name their owner.
     * @param {object[]} primitives Primitive rows in the order of the board.
     */
    constructor(primitives) {
        for (const primitive of primitives) {
            const first = String(primitive?.footprintId)
            const second = String(primitive?.ownerId)
            const third = String(primitive?.ownerIndex)
            this.#add(first, primitive)
            if (second !== first) this.#add(second, primitive)
            if (third !== first && third !== second) this.#add(third, primitive)
        }
    }

    /**
     * Lists the primitives of one footprint in the order of the board.
     * @param {string} footprintId Footprint id.
     * @returns {readonly object[]} Primitive rows.
     */
    primitivesOf(footprintId) {
        return this.#primitivesById.get(footprintId) || NO_PRIMITIVES
    }

    /**
     * Notes one primitive below one owner id.
     * @param {string} ownerId Owner id.
     * @param {object} primitive Primitive row.
     * @returns {void}
     */
    #add(ownerId, primitive) {
        const primitives = this.#primitivesById.get(ownerId)
        if (primitives) primitives.push(primitive)
        else this.#primitivesById.set(ownerId, [primitive])
    }
}
