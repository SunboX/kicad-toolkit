// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const CODE_39_CHARACTERS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%'

// Widths of the five bars and four spaces of each character, 1 for a wide one.
const CODE_39_PATTERNS = [
    '000110100',
    '100100001',
    '001100001',
    '101100000',
    '000110001',
    '100110000',
    '001110000',
    '000100101',
    '100100100',
    '001100100',
    '100001001',
    '001001001',
    '101001000',
    '000011001',
    '100011000',
    '001011000',
    '000001101',
    '100001100',
    '001001100',
    '000011100',
    '100000011',
    '001000011',
    '101000010',
    '000010011',
    '100010010',
    '001010010',
    '000000111',
    '100000110',
    '001000110',
    '000010110',
    '110000001',
    '011000001',
    '111000000',
    '010010001',
    '110010000',
    '011010000',
    '010000101',
    '110000100',
    '011000100',
    '010101000',
    '010100010',
    '010001010',
    '000101010'
]
const CODE_39_STOP = '010010100'

// Widths of the bars and spaces of the values 0 to 105 and of the stop.
const CODE_128_PATTERNS = (
    '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 ' +
    '221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 ' +
    '221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 ' +
    '212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 ' +
    '231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 ' +
    '231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 ' +
    '314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 ' +
    '112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 ' +
    '111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 ' +
    '214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 ' +
    '114131 311141 411131 211412 211214 211232 2331112'
).split(' ')

/** Values that switch the character set of Code 128, by set in use and set wanted. */
const CODE_128_SWITCH = {
    A: { B: 100, C: 99 },
    B: { A: 101, C: 99 },
    C: { A: 101, B: 100 }
}

/** Character sets of Code 128, the preferred ones first. */
const CODE_128_SETS = ['C', 'B', 'A']
const CODE_128_START = { A: 103, B: 104, C: 105 }
const CODE_128_SHIFT = 98
const CODE_128_STOP = 106

/** Encodes texts as barcodes of one row. */
export class LinearBarcodeEncoder {
    /**
     * Encodes a text as Code 39, which knows no small letters.
     * @param {string} text Text.
     * @returns {boolean[] | null} Dark modules from left to right, or none if the code has no sign for a character.
     */
    static code39(text) {
        const values = Array.from(text.toUpperCase(), (character) =>
            CODE_39_CHARACTERS.indexOf(character)
        )
        if (!values.length || values.includes(-1)) return null
        const patterns = [
            CODE_39_STOP,
            ...values.map((value) => CODE_39_PATTERNS[value]),
            CODE_39_STOP
        ]
        return patterns.flatMap((pattern, index) => [
            ...LinearBarcodeEncoder.#modules(
                Array.from(pattern, (wide) => (wide === '1' ? 2 : 1))
            ),
            ...(index < patterns.length - 1 ? [false] : [])
        ])
    }

    /**
     * Encodes a text as Code 128 with the fewest signs.
     * @param {string} text Text.
     * @returns {boolean[] | null} Dark modules from left to right, or none if the code has no sign for a character.
     */
    static code128(text) {
        const bytes = Array.from(text, (character) => character.codePointAt(0))
        if (!bytes.length || bytes.some((byte) => byte > 255)) return null
        const values = LinearBarcodeEncoder.#code128Values(bytes)
        const check =
            values.reduce(
                (sum, value, index) => sum + value * Math.max(index, 1),
                0
            ) % 103
        return [...values, check, CODE_128_STOP].flatMap((value) =>
            LinearBarcodeEncoder.#modules(
                Array.from(CODE_128_PATTERNS[value], Number)
            )
        )
    }

    /**
     * Finds the shortest values for a text. It works from the end of the text,
     * so that it knows for every place and set how many signs are left. Where
     * sets are equal, pairs of digits come first, then small letters.
     * @param {number[]} bytes Characters.
     * @returns {number[]}
     */
    static #code128Values(bytes) {
        const signs = new Array(bytes.length + 1)
        signs[bytes.length] = { C: 0, B: 0, A: 0 }
        for (let place = bytes.length - 1; place >= 0; place -= 1) {
            const inSet = (set) => {
                const step = LinearBarcodeEncoder.#code128Step(
                    bytes,
                    place,
                    set
                )
                return step
                    ? step.values.length + signs[place + step.length][set]
                    : Infinity
            }
            const own = { C: inSet('C'), B: inSet('B'), A: inSet('A') }
            const switched = Math.min(...Object.values(own)) + 1
            signs[place] = Object.fromEntries(
                CODE_128_SETS.map((set) => [set, Math.min(own[set], switched)])
            )
        }

        const values = []
        let current = ''
        for (let place = 0; place < bytes.length; ) {
            const [next] = CODE_128_SETS.map((set) => {
                const step = LinearBarcodeEncoder.#code128Step(
                    bytes,
                    place,
                    set
                )
                const change = set === current ? 0 : 1
                return {
                    set,
                    step,
                    length: step
                        ? change +
                          step.values.length +
                          signs[place + step.length][set]
                        : Infinity
                }
            }).sort((a, b) => a.length - b.length)
            if (next.set !== current) {
                values.push(
                    current
                        ? CODE_128_SWITCH[current][next.set]
                        : CODE_128_START[next.set]
                )
                current = next.set
            }
            values.push(...next.step.values)
            place += next.step.length
        }
        return values
    }

    /**
     * Finds the signs that a character set has for the next characters.
     * @param {number[]} bytes Characters.
     * @param {number} place Place of the next character.
     * @param {string} set Character set in use.
     * @returns {{ length: number, values: number[] } | null}
     */
    static #code128Step(bytes, place, set) {
        const isDigit = (byte) => byte >= 48 && byte <= 57
        if (set === 'C') {
            const [tens, ones] = [bytes[place], bytes[place + 1]]
            return isDigit(tens) && isDigit(ones)
                ? { length: 2, values: [(tens - 48) * 10 + ones - 48] }
                : null
        }
        // Characters above 127 follow a sign of their own.
        const byte = bytes[place] & 0x7f
        const extended =
            bytes[place] > 127
                ? [CODE_128_SWITCH[set === 'A' ? 'B' : 'A'][set]]
                : []
        const own = LinearBarcodeEncoder.#code128Value(byte, set)
        return {
            length: 1,
            values: [
                ...extended,
                ...(own === null
                    ? [
                          CODE_128_SHIFT,
                          LinearBarcodeEncoder.#code128Value(
                              byte,
                              set === 'A' ? 'B' : 'A'
                          )
                      ]
                    : [own])
            ]
        }
    }

    /**
     * Resolves the value of a character in the sets A and B.
     * @param {number} byte Character.
     * @param {string} set Character set.
     * @returns {number | null}
     */
    static #code128Value(byte, set) {
        if (byte < 32) return set === 'A' ? byte + 64 : null
        if (byte < 96) return byte - 32
        return set === 'B' ? byte - 32 : null
    }

    /**
     * Turns widths of bars and spaces into modules.
     * @param {number[]} widths Widths, a bar first.
     * @returns {boolean[]}
     */
    static #modules(widths) {
        return widths.flatMap((width, index) =>
            new Array(width).fill(index % 2 === 0)
        )
    }
}
