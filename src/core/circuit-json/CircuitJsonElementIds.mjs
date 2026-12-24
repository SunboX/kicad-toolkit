// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Text that is part of an id as it stands. */
const CLEAN = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u

/**
 * Makes the ids of Circuit JSON elements. A large board has tens of thousands
 * of them, and nearly all of their parts are clean text already.
 */
export class CircuitJsonElementIds {
    /** Scope of the last id. All ids of a document have the same one. */
    static #scope = ''
    /** What the last scope adds to an id. */
    static #scopePart = ''

    /**
     * Returns the id for a scope and the parts that name an element in it.
     * Empty parts are left out.
     * @param {string} scope Scope of the document.
     * @param {unknown[]} parts Parts in their order.
     * @returns {string}
     */
    static of(scope, parts) {
        if (scope !== CircuitJsonElementIds.#scope) {
            CircuitJsonElementIds.#scope = scope
            CircuitJsonElementIds.#scopePart = CircuitJsonElementIds.part(scope)
        }
        const names = ['cj']
        if (CircuitJsonElementIds.#scopePart) {
            names.push(CircuitJsonElementIds.#scopePart)
        }
        for (const part of parts) {
            const name = CircuitJsonElementIds.part(part)
            if (name) names.push(name)
        }

        return names.join('_')
    }

    /**
     * Writes a value the way it stands in an id.
     * @param {unknown} value Any value.
     * @returns {string} Small letters and digits, with `_` for all between.
     */
    static part(value) {
        const text = String(value ?? '')
        if (CLEAN.test(text)) return text

        return text
            .toLowerCase()
            .replace(/[^a-z0-9]+/gu, '_')
            .replace(/^_+|_+$/gu, '')
    }
}

Object.freeze(CircuitJsonElementIds.prototype)
