// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const FIRST_ORDINAL = 2

/**
 * Gives the elements of one type ids that name one element each.
 */
export class CircuitJsonDistinctIds {
    /**
     * Picks one id per element. The first element that asks for an id in the
     * first place keeps it, so an id that a single element asks for never
     * changes. A later element takes the first of its further ids that is
     * free, and otherwise its last one with an ordinal.
     * @param {string[][]} candidates Per element the ids it asks for, the preferred one first.
     * @returns {string[]} One distinct id per element.
     */
    static assign(candidates) {
        const used = new Set()
        const preferred = candidates.map(([id]) => {
            if (used.has(id)) return null
            used.add(id)
            return id
        })
        const ordinals = new Map()

        return candidates.map((ids, index) => {
            if (preferred[index] !== null) return preferred[index]
            const id =
                ids.find((candidate) => !used.has(candidate)) ??
                CircuitJsonDistinctIds.#numberedId(ids.at(-1), used, ordinals)
            used.add(id)
            return id
        })
    }

    /**
     * Picks one id per name. An id drops the case and the punctuation of its
     * name, so different names may ask for the same one. Elements that repeat a
     * name share its id.
     * @param {unknown[]} names Names in their order.
     * @param {(name: unknown) => string} idOf Returns the id a name asks for.
     * @returns {Map<unknown, string>} Ids by name.
     */
    static byName(names, idOf) {
        const distinct = [...new Set(names)]
        const ids = CircuitJsonDistinctIds.assign(
            distinct.map((name) => [idOf(name)])
        )
        return new Map(distinct.map((name, index) => [name, ids[index]]))
    }

    /**
     * Adds the next free ordinal to an id that is in use.
     * @param {string} base Id in use.
     * @param {Set<string>} used Ids in use.
     * @param {Map<string, number>} ordinals Next ordinal by id.
     * @returns {string}
     */
    static #numberedId(base, used, ordinals) {
        let ordinal = ordinals.get(base) ?? FIRST_ORDINAL
        while (used.has(base + '_' + ordinal)) ordinal += 1
        ordinals.set(base, ordinal + 1)

        return base + '_' + ordinal
    }
}

Object.freeze(CircuitJsonDistinctIds.prototype)
Object.freeze(CircuitJsonDistinctIds)
