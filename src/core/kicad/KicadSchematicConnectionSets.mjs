// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const PLACE_TOLERANCE = 0.01

/**
 * Keeps track of which items of one schematic sheet connect with each other.
 * Every set of connected items is known by its earliest item.
 */
export class KicadSchematicConnectionSets {
    /** @type {number[]} */
    #parents
    /** @type {Map<string, { x: number, y: number, item: number }[]>} */
    #places = new Map()

    /**
     * Starts with items that connect with nothing.
     * @param {number} itemCount Number of items.
     */
    constructor(itemCount) {
        this.#parents = Array.from({ length: itemCount }, (_, item) => item)
    }

    /**
     * Connects two items and everything that already connects with them.
     * @param {number} left First item.
     * @param {number} right Second item.
     * @returns {void}
     */
    join(left, right) {
        const leftRoot = this.find(left)
        const rightRoot = this.find(right)
        this.#parents[Math.max(leftRoot, rightRoot)] = Math.min(
            leftRoot,
            rightRoot
        )
    }

    /**
     * Returns the earliest item of the set that holds an item.
     * @param {number} item Item.
     * @returns {number}
     */
    find(item) {
        let root = item
        while (this.#parents[root] !== root) root = this.#parents[root]

        // Shorten the way for later lookups.
        let current = item
        while (this.#parents[current] !== root) {
            const next = this.#parents[current]
            this.#parents[current] = root
            current = next
        }

        return root
    }

    /**
     * Records that an item has a connection point at a place and returns the
     * items that were recorded there before.
     * @param {{ x?: number, y?: number }} point Connection point.
     * @param {number} item Item.
     * @returns {number[]}
     */
    meet(point, item) {
        const x = Number(point?.x) || 0
        const y = Number(point?.y) || 0
        const column = Math.round(x / PLACE_TOLERANCE)
        const row = Math.round(y / PLACE_TOLERANCE)
        const met = []

        for (const nearColumn of [column - 1, column, column + 1]) {
            for (const nearRow of [row - 1, row, row + 1]) {
                const places = this.#places.get(nearColumn + ':' + nearRow)
                for (const place of places || []) {
                    if (
                        KicadSchematicConnectionSets.samePlace(place, { x, y })
                    ) {
                        met.push(place.item)
                    }
                }
            }
        }

        const key = column + ':' + row
        if (!this.#places.has(key)) this.#places.set(key, [])
        this.#places.get(key).push({ x, y, item })

        return met
    }

    /**
     * Checks point equality with KiCad coordinate tolerance.
     * @param {{ x: number, y: number }} left First point.
     * @param {{ x: number, y: number }} right Second point.
     * @returns {boolean}
     */
    static samePlace(left, right) {
        return (
            Math.abs(left.x - right.x) < PLACE_TOLERANCE &&
            Math.abs(left.y - right.y) < PLACE_TOLERANCE
        )
    }
}
