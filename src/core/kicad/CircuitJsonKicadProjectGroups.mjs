// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Puts keys into groups. Two keys that are joined share a group from then on,
 * with all keys that either of them was joined with before.
 */
export class CircuitJsonKicadProjectGroups {
    #parents = new Map()

    /**
     * Returns the key that stands for the whole group of a key.
     * @param {string} key Any key.
     * @returns {string}
     */
    find(key) {
        let root = key
        while (this.#parents.has(root)) root = this.#parents.get(root)
        let current = key
        while (current !== root) {
            const next = this.#parents.get(current)
            this.#parents.set(current, root)
            current = next
        }
        return root
    }

    /**
     * Joins the groups of two keys.
     * @param {string} first First key.
     * @param {string} second Second key.
     * @returns {void}
     */
    join(first, second) {
        const root = this.find(first)
        const other = this.find(second)
        if (root !== other) this.#parents.set(other, root)
    }
}

Object.freeze(CircuitJsonKicadProjectGroups.prototype)
Object.freeze(CircuitJsonKicadProjectGroups)
