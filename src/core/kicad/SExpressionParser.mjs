// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

const simpleEscapes = Object.freeze({
    a: '\x07',
    b: '\b',
    f: '\f',
    n: '\n',
    r: '\r',
    t: '\t',
    v: '\v',
    '"': '"',
    '\\': '\\'
})

const openCode = 0x28
const closeCode = 0x29
const quoteCode = 0x22
const hashCode = 0x23
const semicolonCode = 0x3b
const backslashCode = 0x5c
const barCode = 0x7c

/**
 * Parser for KiCad-style S-expression files.
 */
export class SExpressionParser {
    /**
     * Parses one S-expression document.
     * @param {string} source
     * @returns {Array}
     */
    static parse(source) {
        return SExpressionParser.#parseTokens(SExpressionParser.#scan(source))
    }

    /**
     * Parses one S-expression document and returns generic parse metadata.
     * @param {string} source
     * @returns {{
     *     root: Array,
     *     metadata: {
     *         rootName: string,
     *         tokenCount: number,
     *         nodeCount: number,
     *         maxDepth: number,
     *         childNameCounts: Record<string, number>,
     *         duplicateChildNames: string[],
     *         scalarTypeCounts: Record<string, number>
     *     }
     * }}
     */
    static parseWithMetadata(source) {
        const scanned = SExpressionParser.#scan(source)
        const root = SExpressionParser.#parseTokens(scanned)

        return {
            root,
            metadata: {
                ...SExpressionTree.describe(root),
                tokenCount: scanned.tokens.length
            }
        }
    }

    /**
     * Builds one S-expression root from tokenized source.
     * @param {{ tokens: string[], texts: number[] }} scanned Token stream and the ascending positions of quoted texts.
     * @returns {Array}
     */
    static #parseTokens({ tokens, texts }) {
        const roots = []
        const stack = []
        let current = null
        let nextText = 0

        for (let position = 0; position < tokens.length; position += 1) {
            const token = tokens[position]
            const isText = position === texts[nextText]
            if (isText) nextText += 1

            if (token === '(' && !isText) {
                const nextList = []
                if (current) {
                    current.push(nextList)
                    stack.push(current)
                } else {
                    roots.push(nextList)
                }
                current = nextList
                continue
            }

            if (token === ')' && !isText) {
                if (!current) {
                    throw new Error('Unexpected closing parenthesis')
                }
                current = stack.pop() || null
                continue
            }

            if (!current) {
                throw new Error('Atom found outside list: ' + token)
            }
            // Up to KiCad 5 the number of a pad has no quotes, but is a text.
            const isPadNumber = current.length === 1 && current[0] === 'pad'
            current.push(
                isText || isPadNumber
                    ? token
                    : SExpressionParser.normalizeToken(token)
            )
        }

        if (current || stack.length > 0) {
            throw new Error('Unclosed S-expression list')
        }

        if (roots.length !== 1) {
            throw new Error('Expected one S-expression root')
        }

        return roots[0]
    }

    /**
     * Tokenizes source while preserving quoted strings.
     * @param {string} source
     * @returns {string[]}
     */
    static tokenize(source) {
        return SExpressionParser.#scan(source).tokens
    }

    /**
     * Tokenizes source and notes where quoted texts stand that could read as a
     * bracket or a number without their quotes. KiCad quotes texts and never
     * numbers, so `"0603"` is a text and `0603` is a number.
     * @param {string} source
     * @returns {{ tokens: string[], texts: number[] }}
     */
    static #scan(source) {
        const text = String(source || '')
        const isWide = /[^\0-\xff]/.test(text)
        const tokens = []
        const texts = []
        let index = 0

        while (index < text.length) {
            const code = text.charCodeAt(index)

            if (SExpressionParser.#isWhitespace(code)) {
                index += 1
                continue
            }

            if (
                code === semicolonCode ||
                (code === hashCode &&
                    SExpressionParser.isLineCommentStart(text, index))
            ) {
                index = SExpressionParser.skipComment(text, index)
                continue
            }

            if (code === openCode || code === closeCode || code === barCode) {
                tokens.push(text[index])
                index += 1
                continue
            }

            if (code === quoteCode) {
                const parsed = SExpressionParser.#readString(
                    text,
                    index,
                    isWide
                )
                // Brackets, signs, the decimal point, and digits lie in this range.
                const first = parsed.value.charCodeAt(0)
                if (first >= 40 && first <= 57) texts.push(tokens.length)
                tokens.push(parsed.value)
                index = parsed.nextIndex
                continue
            }

            const parsed = SExpressionParser.#readAtom(text, index, isWide)
            tokens.push(parsed.value)
            index = parsed.nextIndex
        }

        return { tokens, texts }
    }

    /**
     * Normalizes numeric atoms.
     * @param {string} token
     * @returns {string | number}
     */
    static normalizeToken(token) {
        // Numbers start with a digit, a sign, or the decimal point.
        if (typeof token === 'string') {
            const first = token.charCodeAt(0)
            if (first > 0x39 || first < 0x2b) return token
        }

        if (/^[+-]?0x[0-9a-fA-F_]+$/i.test(token)) {
            const sign = String(token).startsWith('-') ? -1 : 1
            const unsigned = String(token).replace(/^[+-]?0x/i, '')
            return sign * Number.parseInt(unsigned.replace(/_/g, ''), 16)
        }

        if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) {
            return Number(token)
        }
        return token
    }

    /**
     * Skips a line comment.
     * @param {string} text
     * @param {number} index
     * @returns {number}
     */
    static skipComment(text, index) {
        let cursor = index
        while (cursor < text.length && text[cursor] !== '\n') {
            cursor += 1
        }
        return cursor
    }

    /**
     * Reads a quoted string and decodes common escapes.
     * @param {string} text
     * @param {number} index
     * @returns {{ value: string, nextIndex: number }}
     */
    static readString(text, index) {
        const { value, nextIndex } = SExpressionParser.#readString(
            text,
            index,
            false
        )
        return { value, nextIndex }
    }

    /**
     * Reads a quoted string of a file.
     * @param {string} text Content of the file.
     * @param {number} index Place of the opening quote.
     * @param {boolean} isWide Whether the file holds characters of two bytes.
     * @returns {{ value: string, nextIndex: number }}
     */
    static #readString(text, index, isWide) {
        let cursor = index + 1
        let start = cursor
        let value = ''

        while (cursor < text.length) {
            const code = text.charCodeAt(cursor)
            if (code === backslashCode) {
                const parsed = SExpressionParser.readEscapeSequence(
                    text,
                    cursor + 1
                )
                value +=
                    SExpressionParser.#cut(text, start, cursor, isWide) +
                    parsed.value
                cursor = parsed.nextIndex
                start = cursor
                continue
            }
            if (code === quoteCode) {
                return {
                    value:
                        value +
                        SExpressionParser.#cut(text, start, cursor, isWide),
                    nextIndex: cursor + 1
                }
            }
            cursor += 1
        }

        throw new Error('Unclosed quoted string')
    }

    /**
     * Reads an unquoted atom.
     * @param {string} text
     * @param {number} index
     * @returns {{ value: string, nextIndex: number }}
     */
    static readAtom(text, index) {
        const { value, nextIndex } = SExpressionParser.#readAtom(
            text,
            index,
            false
        )
        return { value, nextIndex }
    }

    /**
     * Reads an unquoted atom of a file.
     * @param {string} text Content of the file.
     * @param {number} index Place of the first character.
     * @param {boolean} isWide Whether the file holds characters of two bytes.
     * @returns {{ value: string, nextIndex: number }}
     */
    static #readAtom(text, index, isWide) {
        let cursor = index

        while (
            cursor < text.length &&
            !SExpressionParser.#endsAtom(text.charCodeAt(cursor))
        ) {
            cursor += 1
        }

        return {
            value: SExpressionParser.#cut(text, index, cursor, isWide),
            nextIndex: cursor
        }
    }

    /**
     * Cuts one piece out of a text. A piece of a wide text would need two bytes
     * for each of its characters, even for plain letters, so it is put together
     * from them instead.
     * @param {string} text Source text.
     * @param {number} start First character.
     * @param {number} end Character behind the last one.
     * @param {boolean} isWide Whether the text holds characters of two bytes.
     * @returns {string}
     */
    static #cut(text, start, end, isWide) {
        if (!isWide) return text.slice(start, end)

        let value = ''
        for (let index = start; index < end; index += 1) value += text[index]
        return value
    }

    /**
     * Checks whether a character stands behind an unquoted atom.
     * @param {number} code Character code.
     * @returns {boolean}
     */
    static #endsAtom(code) {
        return (
            code === openCode ||
            code === closeCode ||
            code === barCode ||
            code === semicolonCode ||
            SExpressionParser.#isWhitespace(code)
        )
    }

    /**
     * Checks whether a character is white space as `\s` knows it.
     * @param {number} code Character code.
     * @returns {boolean}
     */
    static #isWhitespace(code) {
        if (code <= 0x20) return code === 0x20 || (code >= 9 && code <= 13)
        return code >= 0xa0 && /\s/.test(String.fromCharCode(code))
    }

    /**
     * Reads a KiCad quoted-string escape sequence.
     * @param {string} text Source text.
     * @param {number} index Index immediately after the backslash.
     * @returns {{ value: string, nextIndex: number }}
     */
    static readEscapeSequence(text, index) {
        const char = text[index]
        if (Object.hasOwn(simpleEscapes, char)) {
            return {
                value: simpleEscapes[char],
                nextIndex: index + 1
            }
        }

        if (char === 'x') {
            return SExpressionParser.readHexEscape(text, index + 1)
        }

        if (SExpressionParser.isOctalDigit(char)) {
            return SExpressionParser.readOctalEscape(text, index)
        }

        return {
            value: '\\',
            nextIndex: index
        }
    }

    /**
     * Reads a one- or two-byte KiCad hex escape.
     * @param {string} text Source text.
     * @param {number} index First possible hex digit.
     * @returns {{ value: string, nextIndex: number }}
     */
    static readHexEscape(text, index) {
        let cursor = index
        let digits = ''

        while (
            cursor < text.length &&
            digits.length < 2 &&
            SExpressionParser.isHexDigit(text[cursor])
        ) {
            digits += text[cursor]
            cursor += 1
        }

        if (digits.length === 0) {
            return { value: 'x', nextIndex: index }
        }

        return {
            value: String.fromCharCode(Number.parseInt(digits, 16)),
            nextIndex: cursor
        }
    }

    /**
     * Reads a one- to three-byte KiCad octal escape.
     * @param {string} text Source text.
     * @param {number} index First octal digit.
     * @returns {{ value: string, nextIndex: number }}
     */
    static readOctalEscape(text, index) {
        let cursor = index
        let digits = ''

        while (
            cursor < text.length &&
            digits.length < 3 &&
            SExpressionParser.isOctalDigit(text[cursor])
        ) {
            digits += text[cursor]
            cursor += 1
        }

        return {
            value: String.fromCharCode(Number.parseInt(digits, 8)),
            nextIndex: cursor
        }
    }

    /**
     * Checks whether a hash begins a KiCad line comment.
     * @param {string} text Source text.
     * @param {number} index Hash character index.
     * @returns {boolean}
     */
    static isLineCommentStart(text, index) {
        let cursor = index - 1
        while (cursor >= 0 && text[cursor] !== '\n' && text[cursor] !== '\r') {
            if (text[cursor] !== ' ' && text[cursor] !== '\t') return false
            cursor -= 1
        }
        return true
    }

    /**
     * Checks whether a character is a hex digit.
     * @param {string | undefined} value Character.
     * @returns {boolean}
     */
    static isHexDigit(value) {
        return /^[0-9a-fA-F]$/.test(value || '')
    }

    /**
     * Checks whether a character is an octal digit.
     * @param {string | undefined} value Character.
     * @returns {boolean}
     */
    static isOctalDigit(value) {
        return /^[0-7]$/.test(value || '')
    }

    /**
     * Decodes a single escaped character.
     * @param {string} value Escape marker.
     * @returns {string}
     */
    static unescapeCharacter(value) {
        return simpleEscapes[value] || value || ''
    }
}
