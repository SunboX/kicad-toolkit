// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionParser } from './SExpressionParser.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const OPEN = 0x28
const CLOSE = 0x29
const QUOTE = 0x22
const BACKSLASH = 0x5c
const HASH = 0x23
const SEMICOLON = 0x3b

/** Nodes that place a schematic within its project. */
const NAMES = Object.freeze([
    'version',
    'uuid',
    'sheet',
    'sheet_instances',
    'embedded_files'
])

const WANTED = new RegExp('(?:' + NAMES.join('|') + ')(?=[\\s()"])', 'uy')

/**
 * Reads what a project needs to know of a schematic. The drawing of a large
 * sheet, which is nearly all of its file, stays unread.
 */
export class KicadSchematicHeader {
    /**
     * Takes the header out of a schematic that is already parsed.
     * Embedded files of a library symbol belong to the symbol.
     * @param {Array} root Complete schematic tree.
     * @returns {Array} Root with the wanted nodes only.
     */
    static of(root) {
        return ['kicad_sch', ...SExpressionTree.children(root, [...NAMES])]
    }

    /**
     * Reads the header from the text of a schematic.
     * @param {string} text Content of the file.
     * @returns {Array | null} Root with the wanted nodes only, or null for a
     * file of another kind.
     * @throws {Error} When the file is damaged.
     */
    static read(text) {
        if (!/^\s*\(\s*kicad_sch(?=[\s()"])/u.test(text)) return null
        const nodes = []
        let depth = 0
        let start = -1
        for (let index = 0; index < text.length; index += 1) {
            const code = text.charCodeAt(index)
            if (code === QUOTE) {
                index = KicadSchematicHeader.#stringEnd(text, index)
            } else if (code === OPEN) {
                depth += 1
                if (depth === 2 && KicadSchematicHeader.#isWanted(text, index))
                    start = index
            } else if (code === CLOSE) {
                depth -= 1
                if (depth < 0) throw new Error('Unexpected closing parenthesis')
                if (depth === 1 && start >= 0) {
                    nodes.push(text.slice(start, index + 1))
                    start = -1
                }
            } else if (
                (code === HASH || code === SEMICOLON) &&
                SExpressionParser.isLineCommentStart(text, index)
            ) {
                index = SExpressionParser.skipComment(text, index) - 1
            }
        }
        if (depth) throw new Error('Unclosed S-expression list')
        return SExpressionParser.parse('(kicad_sch ' + nodes.join('\n') + ')')
    }

    /**
     * Finds the closing quote of a text.
     * @param {string} text Content of the file.
     * @param {number} index Place of the opening quote.
     * @returns {number} Place of the closing quote.
     */
    static #stringEnd(text, index) {
        for (;;) {
            index = text.indexOf('"', index + 1)
            if (index < 0) throw new Error('Unclosed quoted string')
            // A quote behind an odd number of backslashes belongs to the text.
            let before = index - 1
            while (text.charCodeAt(before) === BACKSLASH) before -= 1
            if ((index - before) % 2) return index
        }
    }

    /**
     * Compares the name of a node at the root level.
     * @param {string} text Content of the file.
     * @param {number} index Place of the opening parenthesis.
     * @returns {boolean} Whether the header holds this node.
     */
    static #isWanted(text, index) {
        WANTED.lastIndex = index + 1
        return WANTED.test(text)
    }
}
