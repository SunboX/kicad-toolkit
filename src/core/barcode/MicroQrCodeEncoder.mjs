// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { QrBitBuilder } from './QrBitBuilder.mjs'
import { QrCodeEncoder } from './QrCodeEncoder.mjs'
import { ReedSolomonEncoder } from './ReedSolomonEncoder.mjs'

const REED_SOLOMON = new ReedSolomonEncoder(0x11d, 0)

/**
 * The codes from the smallest to the largest: the version, the error
 * correction, the bits for data, and the words for checks. The place in the
 * list is the number of the code in its format.
 */
const CODES = [
    { version: 1, level: '', dataBits: 20, checkWords: 2 },
    { version: 2, level: 'L', dataBits: 40, checkWords: 5 },
    { version: 2, level: 'M', dataBits: 32, checkWords: 6 },
    { version: 3, level: 'L', dataBits: 84, checkWords: 6 },
    { version: 3, level: 'M', dataBits: 68, checkWords: 8 },
    { version: 4, level: 'L', dataBits: 128, checkWords: 8 },
    { version: 4, level: 'M', dataBits: 112, checkWords: 10 },
    { version: 4, level: 'Q', dataBits: 80, checkWords: 14 }
]

/** Bits that name the mode of a part, and the length of its count by version. */
const MODES = {
    numeric: { indicator: 0, counts: [3, 4, 5, 6] },
    alphanumeric: { indicator: 1, counts: [0, 3, 4, 5] },
    byte: { indicator: 2, counts: [0, 0, 4, 5] }
}

/** Patterns that turn modules over, by row and column. */
const MASKS = [
    (row) => row % 2,
    (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2,
    (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2,
    (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2
]

/** Encodes short texts as Micro QR codes. */
export class MicroQrCodeEncoder {
    /**
     * Encodes a text in the smallest code that holds it.
     * @param {string} text Text.
     * @param {string} [level] Error correction, L, M, or Q. The highest one of other QR codes, H, does not exist here.
     * @returns {boolean[][] | null} Rows of dark modules, or none if the text is too long.
     */
    static encode(text, level = 'L') {
        const bytes = MicroQrCodeEncoder.#bytes(text)
        if (!bytes.length) return null
        const wanted = level === 'H' ? 'Q' : level
        for (const [number, code] of CODES.entries()) {
            // The smallest code only finds errors, which is all that L asks for.
            if ((code.level || 'L') !== wanted) continue
            const bits = QrBitBuilder.bits(bytes, {
                indicator: (mode) => ({
                    value: MODES[mode].indicator,
                    length: code.version - 1
                }),
                countLength: (mode) => MODES[mode].counts[code.version - 1]
            })
            if (!bits || bits.length > code.dataBits) continue
            return MicroQrCodeEncoder.#draw(
                number,
                code.version,
                MicroQrCodeEncoder.#allBits(bits, code)
            )
        }
        return null
    }

    /**
     * Writes a text as bytes. These codes cannot name a character set, so that
     * readers expect Latin letters.
     * @param {string} text Text.
     * @returns {number[]} Latin letters, or UTF-8 for all others.
     */
    static #bytes(text) {
        const codes = Array.from(text, (character) => character.codePointAt(0))
        return codes.some((code) => code > 255)
            ? [...new TextEncoder().encode(text)]
            : codes
    }

    /**
     * Fills the data bits up and adds the check words.
     * @param {number[]} bits Bits of the text.
     * @param {{ version: number, dataBits: number, checkWords: number }} code Code.
     * @returns {number[]}
     */
    static #allBits(bits, { version, dataBits, checkWords }) {
        const end = Math.min(version * 2 + 1, dataBits - bits.length)
        const filled = [...bits, ...new Array(end).fill(0)]
        while (filled.length % 8 && filled.length < dataBits) filled.push(0)
        for (let word = 0xec; filled.length + 8 <= dataBits; word ^= 0xfd) {
            QrBitBuilder.append(filled, word, 8)
        }
        while (filled.length < dataBits) filled.push(0)

        // The last data word of the versions 1 and 3 has only its upper half.
        const words = []
        for (let index = 0; index < dataBits; index += 8) {
            const word = filled.slice(index, index + 8).join('')
            words.push(parseInt(word.padEnd(8, '0'), 2))
        }
        for (const check of REED_SOLOMON.encode(words, checkWords)) {
            QrBitBuilder.append(filled, check, 8)
        }
        return filled
    }

    /**
     * Draws a code with the mask that leaves most dark modules on the edges
     * without a corner square.
     * @param {number} number Number of the code in its format.
     * @param {number} version Version.
     * @param {number[]} bits Bits.
     * @returns {boolean[][]}
     */
    static #draw(number, version, bits) {
        const size = version * 2 + 9
        const frame = MicroQrCodeEncoder.#frame(size)
        const places = QrCodeEncoder.dataPlaces(size, frame, -1)
        const codes = MASKS.map((mask, index) => {
            const code = frame.map((row) => row.map((dark) => dark === true))
            places.forEach(([row, column], place) => {
                code[row][column] =
                    (bits[place] === 1) !== (mask(row, column) === 0)
            })
            MicroQrCodeEncoder.#drawFormat(code, (number << 2) | index)
            return { code, score: MicroQrCodeEncoder.#score(code) }
        })
        return codes.reduce((best, next) =>
            next.score > best.score ? next : best
        ).code
    }

    /**
     * Draws the modules that every code of a size has. Those of the format are
     * taken but still light.
     * @param {number} size Number of modules on one side.
     * @returns {(boolean | undefined)[][]}
     */
    static #frame(size) {
        const frame = Array.from({ length: size }, () =>
            new Array(size).fill(undefined)
        )
        QrCodeEncoder.drawSquare(frame, 3, 3, 4)
        for (let index = 0; index < size; index += 1) {
            frame[0][index] ??= index % 2 === 0
            frame[index][0] ??= index % 2 === 0
        }
        for (let index = 1; index < 9; index += 1) {
            frame[8][index] ??= false
            frame[index][8] ??= false
        }
        return frame
    }

    /**
     * Draws the format of a code.
     * @param {boolean[][]} code Code.
     * @param {number} format Number of the code and of its mask.
     * @returns {void}
     */
    static #drawFormat(code, format) {
        const bits = QrCodeEncoder.checked(format, 10, 0x537) ^ 0x4445
        for (let index = 0; index < 15; index += 1) {
            const isDark = ((bits >> index) & 1) === 1
            if (index < 8) code[index + 1][8] = isDark
            else code[8][15 - index] = isDark
        }
    }

    /**
     * Counts the dark modules on the two edges without a corner square.
     * @param {boolean[][]} code Code.
     * @returns {number}
     */
    static #score(code) {
        const right = code.slice(1).filter((row) => row.at(-1)).length
        const bottom = code.at(-1).slice(1).filter(Boolean).length
        return Math.min(right, bottom) * 16 + Math.max(right, bottom)
    }
}
