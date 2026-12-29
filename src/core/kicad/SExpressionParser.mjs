// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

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
const plusCode = 0x2b
const minusCode = 0x2d
const pointCode = 0x2e
const zeroCode = 0x30
const nineCode = 0x39

/**
 * Numbers with up to this many digits are whole numbers that a power of ten
 * divides, and both are exact. So the result is the one that `Number` gives.
 */
const exactDigits = 15
const powersOfTen = Object.freeze(
    Array.from({ length: exactDigits + 1 }, (_, exponent) => 10 ** exponent)
)

/**
 * Lists that hold named settings only. KiCad reads such a setting without its
 * opening parenthesis too, and its builds from December 2024 to February 2025
 * (9.0.0-rc2 and 9.0.0-rc3) wrote `filter_ratio 0.9)` that way.
 */
const settingLists = Object.freeze(new Set(['teardrops']))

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
        return SExpressionParser.#read(source).root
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
        const { root, tokenCount } = SExpressionParser.#read(source)

        return {
            root,
            metadata: {
                ...SExpressionTree.describe(root),
                tokenCount
            }
        }
    }

    /**
     * Reads a document in one pass. The items of all open lists stand in one
     * array, one list behind the other. A closed list is cut out of it, so it
     * takes no more room than its items need.
     * @param {string} source
     * @returns {{ root: Array, tokenCount: number }}
     */
    static #read(source) {
        const text = String(source || '')
        const isWide = SExpressionParser.#isWide(text)
        const items = []
        const starts = []
        const roots = []
        let start = -1
        let top = 0
        let tokenCount = 0
        let index = 0
        let stop = 0

        while (index < text.length) {
            const code = text.charCodeAt(index)
            if (SExpressionParser.#isWhitespace(code)) {
                index += 1
                continue
            }
            if (SExpressionParser.#startsComment(text, index, code)) {
                index = SExpressionParser.skipComment(text, index)
                continue
            }
            if (index >= stop) stop = WorkProgress.at(index, text.length)

            tokenCount += 1
            if (code === openCode) {
                starts.push(start)
                start = top
                index += 1
                continue
            }
            if (code === closeCode) {
                if (start < 0) {
                    SExpressionParser.#fail(
                        text,
                        'Unexpected closing parenthesis'
                    )
                }
                const list = items.slice(start, top)
                top = start
                start = starts.pop()
                if (start < 0) {
                    roots.push(list)
                } else {
                    items[top] = list
                    top += 1
                }
                index += 1
                continue
            }

            const isInList = start >= 0
            // Up to KiCad 5 the number of a pad has no quotes, but is a text.
            const isPadNumber = top === start + 1 && items[start] === 'pad'
            // A Base64 line in a bar-delimited data node can look numeric.
            const isText =
                isPadNumber ||
                (top >= start + 2 &&
                    items[start] === 'data' &&
                    items[start + 1] === '|')
            const numberEnd =
                isInList && !isText
                    ? SExpressionParser.#numberEnd(text, index, code)
                    : -1
            if (numberEnd > 0) {
                items[top] = SExpressionParser.#number(text, index, numberEnd)
                top += 1
                index = numberEnd
                continue
            }

            const { value, nextIndex } = SExpressionParser.#readToken(
                text,
                index,
                code,
                isWide
            )
            if (!isInList) {
                SExpressionParser.#fail(
                    text,
                    'Atom found outside list: ' + value
                )
            }
            if (
                code !== quoteCode &&
                top > start &&
                settingLists.has(items[start]) &&
                SExpressionParser.#isValueNext(text, nextIndex)
            ) {
                // The closing parenthesis behind the value ends the setting.
                starts.push(start)
                start = top
            }
            items[top] =
                code === quoteCode || isText
                    ? value
                    : SExpressionParser.normalizeToken(value)
            top += 1
            index = nextIndex
        }

        if (start >= 0) throw new Error('Unclosed S-expression list')
        if (roots.length !== 1) {
            throw new Error('Expected one S-expression root')
        }

        return { root: roots[0], tokenCount }
    }

    /**
     * Tells whether a value follows a name, and not a list or the end of one.
     * @param {string} text Content of the file.
     * @param {number} index Place behind the name.
     * @returns {boolean}
     */
    static #isValueNext(text, index) {
        let cursor = index
        while (SExpressionParser.#isWhitespace(text.charCodeAt(cursor))) {
            cursor += 1
        }
        const code = text.charCodeAt(cursor)
        return cursor < text.length && code !== openCode && code !== closeCode
    }

    /**
     * Reports a wrong structure. A quoted text without an end comes first,
     * wherever it stands, since it is the reason for the rest.
     * @param {string} text Content of the file.
     * @param {string} message Description of the wrong structure.
     * @returns {never}
     */
    static #fail(text, message) {
        SExpressionParser.tokenize(text)
        throw new Error(message)
    }

    /**
     * Finds the end of a plain decimal number such as `-12.5`.
     * @param {string} text Content of the file.
     * @param {number} index Place of the first character.
     * @param {number} code Code of the first character.
     * @returns {number} Place behind the number, or -1 for all other atoms and for numbers with very many digits.
     */
    static #numberEnd(text, index, code) {
        if (code > nineCode || code < plusCode) return -1

        let cursor = index
        let digits = 0
        let points = 0
        let current = code
        if (code === minusCode || code === plusCode) {
            cursor += 1
            current = text.charCodeAt(cursor)
        }
        while (
            (current >= zeroCode && current <= nineCode) ||
            (current === pointCode && digits > 0 && points === 0)
        ) {
            if (current === pointCode) points += 1
            else digits += 1
            cursor += 1
            current = text.charCodeAt(cursor)
        }
        const isNumber =
            digits > 0 &&
            digits <= exactDigits &&
            (cursor >= text.length || SExpressionParser.#endsAtom(current))

        return isNumber ? cursor : -1
    }

    /**
     * Reads a plain decimal number without cutting it out of the text.
     * @param {string} text Content of the file.
     * @param {number} index Place of the first character.
     * @param {number} end Place behind the number.
     * @returns {number}
     */
    static #number(text, index, end) {
        let digits = 0
        let decimals = 0
        for (let cursor = index; cursor < end; cursor += 1) {
            const code = text.charCodeAt(cursor)
            if (code >= zeroCode) digits = digits * 10 + code - zeroCode
            else if (code === pointCode) decimals = end - cursor - 1
        }
        const value = decimals ? digits / powersOfTen[decimals] : digits

        return text.charCodeAt(index) === minusCode ? -value : value
    }

    /**
     * Tokenizes source while preserving quoted strings.
     * @param {string} source
     * @returns {string[]}
     */
    static tokenize(source) {
        const text = String(source || '')
        const isWide = SExpressionParser.#isWide(text)
        const tokens = []
        let index = 0

        while (index < text.length) {
            const code = text.charCodeAt(index)
            if (SExpressionParser.#isWhitespace(code)) {
                index += 1
            } else if (SExpressionParser.#startsComment(text, index, code)) {
                index = SExpressionParser.skipComment(text, index)
            } else if (code === openCode || code === closeCode) {
                tokens.push(text[index])
                index += 1
            } else {
                const { value, nextIndex } = SExpressionParser.#readToken(
                    text,
                    index,
                    code,
                    isWide
                )
                tokens.push(value)
                index = nextIndex
            }
        }

        return tokens
    }

    /**
     * Reads a quoted text, a bar, or an atom.
     * @param {string} text Content of the file.
     * @param {number} index Place of the first character.
     * @param {number} code Code of the first character.
     * @param {boolean} isWide Whether the file holds characters of two bytes.
     * @returns {{ value: string, nextIndex: number }}
     */
    static #readToken(text, index, code, isWide) {
        if (code === quoteCode) {
            return SExpressionParser.#readString(text, index, isWide)
        }
        if (code === barCode) return { value: '|', nextIndex: index + 1 }

        return SExpressionParser.#readAtom(text, index, isWide)
    }

    /**
     * Tells whether a text holds characters of two bytes.
     * @param {string} text Content of the file.
     * @returns {boolean}
     */
    static #isWide(text) {
        return /[^\0-\xff]/.test(text)
    }

    /**
     * Tells whether a comment starts at a place.
     * @param {string} text Content of the file.
     * @param {number} index Place of the character.
     * @param {number} code Code of the character.
     * @returns {boolean}
     */
    static #startsComment(text, index, code) {
        return (
            code === semicolonCode ||
            (code === hashCode &&
                SExpressionParser.isLineCommentStart(text, index))
        )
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
