// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { QrBitBuilder } from './QrBitBuilder.mjs'
import { ReedSolomonEncoder } from './ReedSolomonEncoder.mjs'

const REED_SOLOMON = new ReedSolomonEncoder(0x11d, 0)

/** Number of check words in each block, by level and version. */
const CHECK_WORDS = {
    L: [
        7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30,
        28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
        30, 30, 30, 30
    ],
    M: [
        10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26,
        26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
        28, 28, 28, 28
    ],
    Q: [
        13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28,
        26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
        30, 30, 30, 30
    ],
    H: [
        17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28,
        26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
        30, 30, 30, 30
    ]
}

/** Number of blocks, by level and version. */
const BLOCKS = {
    L: [
        1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10,
        12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25
    ],
    M: [
        1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17,
        17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47,
        49
    ],
    Q: [
        1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23,
        23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65,
        68
    ],
    H: [
        1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25,
        25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74,
        77, 81
    ]
}

/** Bits that name the mode of a part, and the length of its count in small, medium, and large codes. */
const MODES = {
    numeric: { indicator: 1, counts: [10, 12, 14] },
    alphanumeric: { indicator: 2, counts: [9, 11, 13] },
    byte: { indicator: 4, counts: [8, 16, 16] }
}

/** Bits of the levels in the format of a code. */
const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 }

/** Patterns that turn modules over, by row and column. */
const MASKS = [
    (row, column) => (row + column) % 2,
    (row) => row % 2,
    (row, column) => column % 3,
    (row, column) => (row + column) % 3,
    (row, column) => (Math.floor(row / 2) + Math.floor(column / 3)) % 2,
    (row, column) => ((row * column) % 2) + ((row * column) % 3),
    (row, column) => (((row * column) % 2) + ((row * column) % 3)) % 2,
    (row, column) => (((row + column) % 2) + ((row * column) % 3)) % 2
]

/** Encodes texts as QR codes. */
export class QrCodeEncoder {
    /**
     * Encodes a text in the smallest code that holds it.
     * @param {string} text Text.
     * @param {string} [level] Error correction, L, M, Q, or H.
     * @returns {boolean[][] | null} Rows of dark modules, or none if the text is too long.
     */
    static encode(text, level = 'L') {
        const bytes = [...new TextEncoder().encode(text)]
        if (!bytes.length) return null
        for (let version = 1; version <= 40; version += 1) {
            const bits = QrBitBuilder.bits(bytes, {
                indicator: (mode) => ({
                    value: MODES[mode].indicator,
                    length: 4
                }),
                countLength: (mode) =>
                    MODES[mode].counts[version < 10 ? 0 : version < 27 ? 1 : 2]
            })
            if (!bits) continue
            // Texts beyond plain ASCII name their character set, UTF-8.
            if (bytes.some((byte) => byte > 127)) {
                bits.unshift(0, 1, 1, 1, 0, 0, 0, 1, 1, 0, 1, 0)
            }
            if (bits.length > QrCodeEncoder.#dataWords(version, level) * 8) {
                continue
            }
            return QrCodeEncoder.#draw(
                version,
                level,
                QrCodeEncoder.#words(version, level, bits)
            )
        }
        return null
    }

    /**
     * Counts the words of a code, without the modules that every code has.
     * @param {number} version Version.
     * @returns {number}
     */
    static #allWords(version) {
        let modules = (16 * version + 128) * version + 64
        if (version >= 2) {
            const count = Math.floor(version / 7) + 2
            modules -= (25 * count - 10) * count - 55
        }
        if (version >= 7) modules -= 36
        return Math.floor(modules / 8)
    }

    /**
     * Counts the words of a code for data.
     * @param {number} version Version.
     * @param {string} level Error correction.
     * @returns {number}
     */
    static #dataWords(version, level) {
        return (
            QrCodeEncoder.#allWords(version) -
            CHECK_WORDS[level][version - 1] * BLOCKS[level][version - 1]
        )
    }

    /**
     * Fills the data words up, adds the check words, and mixes the blocks.
     * @param {number} version Version.
     * @param {string} level Error correction.
     * @param {number[]} bits Bits of the text.
     * @returns {number[]}
     */
    static #words(version, level, bits) {
        const count = QrCodeEncoder.#dataWords(version, level)
        const filled = [
            ...bits,
            ...new Array(Math.min(4, count * 8 - bits.length)).fill(0)
        ]
        while (filled.length % 8) filled.push(0)
        const words = []
        for (let index = 0; index < filled.length; index += 8) {
            words.push(parseInt(filled.slice(index, index + 8).join(''), 2))
        }
        for (let index = 0; words.length < count; index += 1) {
            words.push(index % 2 ? 0x11 : 0xec)
        }

        const blockCount = BLOCKS[level][version - 1]
        const checkCount = CHECK_WORDS[level][version - 1]
        const shortLength = Math.floor(count / blockCount)
        const shortBlocks = blockCount - (count % blockCount)
        const data = []
        for (let index = 0, place = 0; index < blockCount; index += 1) {
            const length = shortLength + (index < shortBlocks ? 0 : 1)
            data.push(words.slice(place, place + length))
            place += length
        }
        const checks = data.map((block) =>
            REED_SOLOMON.encode(block, checkCount)
        )
        const mix = (blocks, length) =>
            Array.from({ length }, (_, index) =>
                blocks.map((block) => block[index])
            )
                .flat()
                .filter((word) => word !== undefined)
        return [...mix(data, shortLength + 1), ...mix(checks, checkCount)]
    }

    /**
     * Draws a code with the mask that scanners read best.
     * @param {number} version Version.
     * @param {string} level Error correction.
     * @param {number[]} words Words.
     * @returns {boolean[][]}
     */
    static #draw(version, level, words) {
        const size = version * 4 + 17
        const frame = QrCodeEncoder.#frame(version, size)
        const places = QrCodeEncoder.dataPlaces(size, frame, 6)
        const codes = MASKS.map((mask, index) => {
            const code = frame.map((row) => row.map((dark) => dark === true))
            places.forEach(([row, column], place) => {
                const bit =
                    (words[place >> 3] >> (7 - (place & 7))) & 1 ? true : false
                code[row][column] = bit !== (mask(row, column) === 0)
            })
            QrCodeEncoder.#drawFormat(code, LEVEL_BITS[level], index)
            return { code, penalty: QrCodeEncoder.#penalty(code) }
        })
        return codes.reduce((best, next) =>
            next.penalty < best.penalty ? next : best
        ).code
    }

    /**
     * Lists the places of the data from the lower right corner in columns of
     * two, up and down in turns.
     * @param {number} size Number of modules on one side.
     * @param {(boolean | undefined)[][]} frame Code with the modules that are taken.
     * @param {number} skipped Column that holds no data.
     * @returns {number[][]} Rows and columns.
     */
    static dataPlaces(size, frame, skipped) {
        const places = []
        let isUpwards = true
        for (let right = size - 1; right > 0; right -= 2) {
            if (right === skipped) right -= 1
            for (let step = 0; step < size; step += 1) {
                const row = isUpwards ? size - 1 - step : step
                for (const column of [right, right - 1]) {
                    if (frame[row][column] === undefined) {
                        places.push([row, column])
                    }
                }
            }
            isUpwards = !isUpwards
        }
        return places
    }

    /**
     * Draws a square with a ring around it and a light border.
     * @param {(boolean | undefined)[][]} frame Code.
     * @param {number} row Middle row.
     * @param {number} column Middle column.
     * @param {number} reach Modules from the middle to the outer edge.
     * @returns {void}
     */
    static drawSquare(frame, row, column, reach) {
        for (let y = -reach; y <= reach; y += 1) {
            for (let x = -reach; x <= reach; x += 1) {
                const ring = Math.max(Math.abs(x), Math.abs(y))
                if (frame[row + y]?.[column + x] === undefined) {
                    if (frame[row + y] && column + x in frame[row + y]) {
                        frame[row + y][column + x] =
                            reach === 4 ? ring !== 2 && ring !== 4 : ring !== 1
                    }
                }
            }
        }
    }

    /**
     * Draws the modules that every code of a version has. Those of the format
     * are taken but still light.
     * @param {number} version Version.
     * @param {number} size Number of modules on one side.
     * @returns {(boolean | undefined)[][]}
     */
    static #frame(version, size) {
        const frame = Array.from({ length: size }, () =>
            new Array(size).fill(undefined)
        )
        QrCodeEncoder.drawSquare(frame, 3, 3, 4)
        QrCodeEncoder.drawSquare(frame, 3, size - 4, 4)
        QrCodeEncoder.drawSquare(frame, size - 4, 3, 4)

        const middles = QrCodeEncoder.#squarePlaces(version, size)
        for (const row of middles) {
            for (const column of middles) {
                const isCorner =
                    (row === 6 && column === 6) ||
                    (row === 6 && column === size - 7) ||
                    (row === size - 7 && column === 6)
                if (!isCorner) {
                    QrCodeEncoder.drawSquare(frame, row, column, 2)
                }
            }
        }
        for (let index = 0; index < size; index += 1) {
            frame[6][index] ??= index % 2 === 0
            frame[index][6] ??= index % 2 === 0
        }
        for (let index = 0; index < 9; index += 1) {
            frame[8][index] ??= false
            frame[index][8] ??= false
            if (index < 8) {
                frame[8][size - 1 - index] ??= false
                frame[size - 1 - index][8] ??= false
            }
        }
        frame[size - 8][8] = true
        if (version >= 7) {
            const bits = QrCodeEncoder.checked(version, 12, 0x1f25)
            for (let index = 0; index < 18; index += 1) {
                const isDark = ((bits >> index) & 1) === 1
                const [a, b] = [size - 11 + (index % 3), Math.floor(index / 3)]
                frame[a][b] = isDark
                frame[b][a] = isDark
            }
        }
        return frame
    }

    /**
     * Lists the rows and columns of the small squares.
     * @param {number} version Version.
     * @param {number} size Number of modules on one side.
     * @returns {number[]}
     */
    static #squarePlaces(version, size) {
        if (version === 1) return []
        const count = Math.floor(version / 7) + 2
        const step =
            version === 32
                ? 26
                : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
        return [
            6,
            ...Array.from(
                { length: count - 1 },
                (_, index) => size - 7 - (count - 2 - index) * step
            )
        ]
    }

    /**
     * Adds check bits to a number.
     * @param {number} value Number.
     * @param {number} length Number of check bits.
     * @param {number} polynomial Polynomial of the check.
     * @returns {number}
     */
    static checked(value, length, polynomial) {
        let rest = value
        for (let index = 0; index < length; index += 1) {
            rest = (rest << 1) ^ ((rest >> (length - 1)) * polynomial)
        }
        return (value << length) | rest
    }

    /**
     * Draws the format of a code, twice.
     * @param {boolean[][]} code Code.
     * @param {number} level Bits of the error correction.
     * @param {number} mask Number of the mask.
     * @returns {void}
     */
    static #drawFormat(code, level, mask) {
        const size = code.length
        const bits =
            QrCodeEncoder.checked((level << 3) | mask, 10, 0x537) ^ 0x5412
        for (let index = 0; index < 15; index += 1) {
            const isDark = ((bits >> index) & 1) === 1
            const near = index < 6 ? index : index < 8 ? index + 1 : 14 - index
            if (index < 8) {
                code[near][8] = isDark
                code[8][size - 1 - index] = isDark
            } else {
                code[8][index === 8 ? 7 : near] = isDark
                code[size - 15 + index][8] = isDark
            }
        }
    }

    /**
     * Counts what makes a code hard to read: long runs, blocks, runs that look
     * like the corners, and more dark than light modules or the other way.
     * @param {boolean[][]} code Code.
     * @returns {number}
     */
    static #penalty(code) {
        const size = code.length
        const columns = code[0].map((_, column) =>
            code.map((row) => row[column])
        )
        let penalty = 0
        for (const line of [...code, ...columns]) {
            penalty += QrCodeEncoder.#linePenalty(line)
        }
        let dark = 0
        for (let row = 0; row < size; row += 1) {
            for (let column = 0; column < size; column += 1) {
                const isDark = code[row][column]
                if (isDark) dark += 1
                if (
                    row + 1 < size &&
                    column + 1 < size &&
                    isDark === code[row][column + 1] &&
                    isDark === code[row + 1][column] &&
                    isDark === code[row + 1][column + 1]
                ) {
                    penalty += 3
                }
            }
        }
        const share = (dark * 100) / (size * size)
        return penalty + Math.floor(Math.abs(share - 50) / 5) * 10
    }

    /**
     * Counts the long runs of a row or a column, and those like the corners.
     * @param {boolean[]} line Modules.
     * @returns {number}
     */
    static #linePenalty(line) {
        let penalty = 0
        let run = 1
        for (let index = 1; index <= line.length; index += 1) {
            if (index < line.length && line[index] === line[index - 1]) run += 1
            else {
                if (run >= 5) penalty += run - 2
                run = 1
            }
        }
        const text = line.map((isDark) => (isDark ? '1' : '0')).join('')
        const isLight = (from, to) =>
            !text.slice(Math.max(from, 0), to).includes('1')
        for (
            let index = text.indexOf('1011101');
            index >= 0;
            index = text.indexOf('1011101', index + 1)
        ) {
            if (isLight(index - 4, index) || isLight(index + 7, index + 11)) {
                penalty += 40
            }
        }
        return penalty
    }
}
