// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadLayerResolver } from './KicadLayerResolver.mjs'

const LAST_COPPER_ORDINAL = 31

/**
 * Brings the layer names of a board into the names KiCad uses today.
 *
 * Files up to KiCad 5 write the name a user gave to a copper layer wherever
 * the layer is used. Only its number in the layer table tells which layer it
 * is. Newer files write the fixed name, and the given one as an alias.
 */
export class KicadPcbLayerNames {
    /**
     * Returns the board with fixed names for its copper layers. A given name
     * becomes the alias of its layer.
     * @param {Array} root Parsed board expression.
     * @returns {Array} The same expression when every name is fixed already.
     */
    static canonical(root) {
        const names = KicadPcbLayerNames.#givenNames(root)
        if (!names.size) return root
        return root.map((node) =>
            isNamed(node, 'layers')
                ? node.map((row) => KicadPcbLayerNames.#tableRow(row, names))
                : KicadPcbLayerNames.#renamed(node, names)
        )
    }

    /**
     * Collects the given names of copper layers.
     * @param {Array} root Parsed board expression.
     * @returns {Map<string, string>} Fixed names by given names.
     */
    static #givenNames(root) {
        const table = root.find((node) => isNamed(node, 'layers')) || []
        const fixedNames = new Map(
            KicadLayerResolver.standardLayers()
                .filter(({ ordinal }) => ordinal <= LAST_COPPER_ORDINAL)
                .map(({ ordinal, name }) => [ordinal, name])
        )
        return new Map(
            table
                .filter(
                    (row) =>
                        Array.isArray(row) &&
                        fixedNames.has(Number(row[0])) &&
                        KicadLayerResolver.ordinalForLayer(row[1]) === null
                )
                .map((row) => [String(row[1]), fixedNames.get(Number(row[0]))])
        )
    }

    /**
     * Writes one row of the layer table with its fixed name.
     * @param {unknown} row Layer row.
     * @param {Map<string, string>} names Fixed names by given names.
     * @returns {unknown}
     */
    static #tableRow(row, names) {
        const name = Array.isArray(row) ? names.get(String(row[1])) : undefined
        return name ? [row[0], name, row[2], String(row[1])] : row
    }

    /**
     * Replaces given names wherever a node refers to layers.
     * @param {unknown} node Board expression.
     * @param {Map<string, string>} names Fixed names by given names.
     * @returns {unknown}
     */
    static #renamed(node, names) {
        if (!Array.isArray(node)) return node
        const isReference = /^(?:.*_)?layers?$/u.test(String(node[0]))
        return node.map((entry, index) => {
            if (Array.isArray(entry)) {
                return KicadPcbLayerNames.#renamed(entry, names)
            }
            return isReference && index > 0
                ? (names.get(String(entry)) ?? entry)
                : entry
        })
    }
}

/**
 * Returns whether an expression is a node with the given name.
 * @param {unknown} node Candidate expression.
 * @param {string} name Node name.
 * @returns {boolean}
 */
function isNamed(node, name) {
    return Array.isArray(node) && node[0] === name
}
