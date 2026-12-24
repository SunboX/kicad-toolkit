// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Index of every list of elements that is being built. */
const INDEXES = new WeakMap()

/**
 * Knows the nets of a list of elements while it is built. Every pad, track,
 * and area asks whether its net is there, so the list must not be searched
 * for each of them. Elements are only appended to such a list, and a net
 * keeps its id and its name.
 */
export class CircuitJsonSourceNetIndex {
    /** @type {object[]} */
    #elements
    /** Number of elements that were looked at. */
    #count = 0
    /** @type {Set<unknown>} */
    #ids = new Set()
    /** @type {Set<string>} */
    #names = new Set()

    /**
     * @param {object[]} elements List that is being built.
     */
    constructor(elements) {
        this.#elements = elements
    }

    /**
     * Returns the index of a list, with everything appended so far.
     * @param {object[]} elements List that is being built.
     * @returns {CircuitJsonSourceNetIndex}
     */
    static of(elements) {
        let index = INDEXES.get(elements)
        if (!index) {
            index = new CircuitJsonSourceNetIndex(elements)
            INDEXES.set(elements, index)
        }
        index.#readOn()

        return index
    }

    /**
     * Tells whether the list holds a net.
     * @param {string} sourceNetId Id of the net.
     * @returns {boolean}
     */
    has(sourceNetId) {
        return this.#ids.has(sourceNetId)
    }

    /**
     * Returns a name that no net of the list has.
     * @param {string} name Wanted name.
     * @returns {string} The name itself or the name with a number.
     */
    freeName(name) {
        if (!this.#names.has(name)) return name
        for (let suffix = 2; ; suffix += 1) {
            const candidate = `${name}_${suffix}`
            if (!this.#names.has(candidate)) return candidate
        }
    }

    /**
     * Looks at the elements that were appended since the last call.
     * @returns {void}
     */
    #readOn() {
        for (; this.#count < this.#elements.length; this.#count += 1) {
            const element = this.#elements[this.#count]
            if (element.type !== 'source_net') continue
            const name = String(element.name || '').trim()

            this.#ids.add(element.source_net_id)
            if (name) this.#names.add(name)
        }
    }
}

Object.freeze(CircuitJsonSourceNetIndex.prototype)
Object.freeze(CircuitJsonSourceNetIndex)
