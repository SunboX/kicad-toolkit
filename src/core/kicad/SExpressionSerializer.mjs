// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Entries that a node may have in one line of a document. */
const MOST_ENTRIES_IN_LINE = 12

/**
 * Serializes KiCad-style S-expression trees back to source text.
 */
export class SExpressionSerializer {
    /**
     * Serializes one S-expression value.
     * @param {unknown} value S-expression tree, list, or scalar.
     * @returns {string}
     */
    static serialize(value) {
        return SExpressionSerializer.#serializeValue(value, false, false)
    }

    /**
     * Serializes one S-expression document and appends a trailing newline.
     * KiCad refuses files with very long lines, so nodes with many entries
     * start a line for each of them.
     * @param {unknown} value S-expression root.
     * @returns {string}
     */
    static serializeDocument(value) {
        return SExpressionSerializer.#serializeValue(value, true, false) + '\n'
    }

    /**
     * Serializes one value.
     * @param {unknown} value S-expression value.
     * @param {boolean} hasLines Whether nodes may start a new line.
     * @param {boolean} isHead Whether the scalar is a node head token.
     * @returns {string}
     */
    static #serializeValue(value, hasLines, isHead) {
        if (Array.isArray(value)) {
            return SExpressionSerializer.#serializeNode(value, hasLines)
        }

        if (typeof value === 'number') {
            return Number.isFinite(value) ? String(value) : '0'
        }

        if (typeof value === 'boolean') {
            return value ? 'yes' : 'no'
        }

        const text = String(value ?? '')
        if (isHead || SExpressionSerializer.#isBareAtom(text)) {
            return text || '""'
        }

        return SExpressionSerializer.#quote(text)
    }

    /**
     * Serializes one node list.
     * @param {unknown[]} node Node values.
     * @param {boolean} hasLines Whether nodes may start a new line.
     * @returns {string}
     */
    static #serializeNode(node, hasLines) {
        const isLong = hasLines && node.length > MOST_ENTRIES_IN_LINE
        const text = node
            .map((entry, index) => {
                const separator = isLong && Array.isArray(entry) ? '\n' : ' '
                return (
                    (index ? separator : '') +
                    SExpressionSerializer.#serializeValue(
                        entry,
                        hasLines,
                        index === 0
                    )
                )
            })
            .join('')
        return '(' + text + ')'
    }

    /**
     * Quotes one scalar string.
     * @param {string} value Raw string value.
     * @returns {string}
     */
    static #quote(value) {
        return (
            '"' +
            value
                .replace(/\\/g, '\\\\')
                .replace(/"/g, '\\"')
                .replace(/\n/g, '\\n')
                .replace(/\r/g, '\\r')
                .replace(/\t/g, '\\t') +
            '"'
        )
    }

    /**
     * Returns true when a scalar can be emitted as a bare KiCad atom.
     * @param {string} value Raw scalar value.
     * @returns {boolean}
     */
    static #isBareAtom(value) {
        return /^[a-z_][a-z0-9_-]*$/u.test(value)
    }
}
