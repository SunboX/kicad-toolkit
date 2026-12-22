// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { DataMatrixTextEncoder } from './DataMatrixTextEncoder.mjs'
import { ReedSolomonEncoder } from './ReedSolomonEncoder.mjs'

const REED_SOLOMON = new ReedSolomonEncoder(0x12d, 1)

/**
 * The codes from the smallest to the largest: rows, columns, rows and columns
 * of a field between the lines, words for data, words for checks, and blocks.
 */
const SIZES = [
    [10, 10, 8, 8, 3, 5, 1],
    [12, 12, 10, 10, 5, 7, 1],
    [8, 18, 6, 16, 5, 7, 1],
    [14, 14, 12, 12, 8, 10, 1],
    [8, 32, 6, 14, 10, 11, 1],
    [16, 16, 14, 14, 12, 12, 1],
    [12, 26, 10, 24, 16, 14, 1],
    [18, 18, 16, 16, 18, 14, 1],
    [20, 20, 18, 18, 22, 18, 1],
    [12, 36, 10, 16, 22, 18, 1],
    [22, 22, 20, 20, 30, 20, 1],
    [16, 36, 14, 16, 32, 24, 1],
    [24, 24, 22, 22, 36, 24, 1],
    [26, 26, 24, 24, 44, 28, 1],
    [16, 48, 14, 22, 49, 28, 1],
    [32, 32, 14, 14, 62, 36, 1],
    [36, 36, 16, 16, 86, 42, 1],
    [40, 40, 18, 18, 114, 48, 1],
    [44, 44, 20, 20, 144, 56, 1],
    [48, 48, 22, 22, 174, 68, 1],
    [52, 52, 24, 24, 204, 84, 2],
    [64, 64, 14, 14, 280, 112, 2],
    [72, 72, 16, 16, 368, 144, 4],
    [80, 80, 18, 18, 456, 192, 4],
    [88, 88, 20, 20, 576, 224, 4],
    [96, 96, 22, 22, 696, 272, 4],
    [104, 104, 24, 24, 816, 336, 6],
    [120, 120, 18, 18, 1050, 408, 6],
    [132, 132, 20, 20, 1304, 496, 8],
    [144, 144, 22, 22, 1558, 620, 10]
].map(([rows, columns, fieldRows, fieldColumns, data, checks, blocks]) => ({
    rows,
    columns,
    fieldRows,
    fieldColumns,
    data,
    checks,
    blocks
}))

/** Places of the eight bits of a word beside its last one, by row and column. */
const WORD = [
    [-2, -2],
    [-2, -1],
    [-1, -2],
    [-1, -1],
    [-1, 0],
    [0, -2],
    [0, -1],
    [0, 0]
]

/** Encodes texts as Data Matrix codes. */
export class DataMatrixEncoder {
    /**
     * Encodes a text in the smallest code that holds it.
     * @param {string} text Text.
     * @returns {boolean[][] | null} Rows of dark modules, or none if the text is too long.
     */
    static encode(text) {
        if (!text) return null
        const words = DataMatrixTextEncoder.words(
            text,
            SIZES.map(({ data }) => data)
        )
        const size = SIZES.find(({ data }) => data >= words?.length)
        if (!size) return null
        return DataMatrixEncoder.#draw(
            size,
            DataMatrixEncoder.#allWords(words, size)
        )
    }

    /**
     * Fills the data words up and adds the check words of all blocks.
     * @param {number[]} words Words of the text.
     * @param {{ data: number, checks: number, blocks: number }} size Code.
     * @returns {number[]}
     */
    static #allWords(words, { data, checks, blocks }) {
        const all = [...words]
        for (let place = all.length + 1; place <= data; place += 1) {
            // Padding words after the first one change with their place.
            const value =
                place === words.length + 1 ? 129 : 130 + ((149 * place) % 253)
            all.push(value > 254 ? value - 254 : value)
        }
        for (let block = 0; block < blocks; block += 1) {
            REED_SOLOMON.encode(
                all.slice(0, data).filter((_, at) => at % blocks === block),
                checks / blocks
            ).forEach((check, at) => {
                // The blocks of the largest code differ in length.
                const place =
                    data === 1558 ? (block + blocks - 8) % blocks : block
                all[data + at * blocks + place] = check
            })
        }
        return all
    }

    /**
     * Draws a code with the lines around its fields.
     * @param {{ rows: number, columns: number, fieldRows: number, fieldColumns: number }} size Code.
     * @param {number[]} words Words.
     * @returns {boolean[][]}
     */
    static #draw({ rows, columns, fieldRows, fieldColumns }, words) {
        const height = fieldRows + 2
        const width = fieldColumns + 2
        const bits = DataMatrixEncoder.#bits(
            (rows / height) * fieldRows,
            (columns / width) * fieldColumns,
            words
        )
        return Array.from({ length: rows }, (_, row) =>
            Array.from({ length: columns }, (_, column) => {
                const [y, x] = [row % height, column % width]
                if (x === 0 || y === height - 1) return true
                if (y === 0) return x % 2 === 0
                if (x === width - 1) return y % 2 === 1
                return bits[row - 2 * Math.floor(row / height) - 1][
                    column - 2 * Math.floor(column / width) - 1
                ]
            })
        )
    }

    /**
     * Places the bits of the words in diagonal ways through the code.
     * @param {number} rows Rows of data.
     * @param {number} columns Columns of data.
     * @param {number[]} words Words.
     * @returns {boolean[][]}
     */
    static #bits(rows, columns, words) {
        const bits = Array.from({ length: rows }, () => new Array(columns))
        let next = 0
        const place = (cells) => {
            const word = words[next]
            next += 1
            cells.forEach(([row, column], index) => {
                bits[row][column] = ((word >> (7 - index)) & 1) === 1
            })
        }
        // Words that leave the code at the top or left go on at the other side.
        const placeAt = (row, column) =>
            place(
                WORD.map(([y, x]) => {
                    let [cellRow, cellColumn] = [row + y, column + x]
                    if (cellRow < 0) {
                        cellRow += rows
                        cellColumn += 4 - ((rows + 4) % 8)
                    }
                    if (cellColumn < 0) {
                        cellColumn += columns
                        cellRow += 4 - ((columns + 4) % 8)
                    }
                    return [cellRow, cellColumn]
                })
            )

        let [row, column] = [4, 0]
        while (row < rows || column < columns) {
            const corner = DataMatrixEncoder.#corner(row, column, rows, columns)
            if (corner) place(corner)
            do {
                if (row < rows && column >= 0 && !(column in bits[row])) {
                    placeAt(row, column)
                }
                row -= 2
                column += 2
            } while (row >= 0 && column < columns)
            row += 1
            column += 3
            do {
                if (row >= 0 && column < columns && !(column in bits[row])) {
                    placeAt(row, column)
                }
                row += 2
                column -= 2
            } while (row < rows && column >= 0)
            row += 3
            column += 1
        }
        // Some sizes leave four modules in the last corner.
        for (const y of [1, 2]) {
            for (const x of [1, 2]) {
                if (!(columns - x in bits[rows - y])) {
                    bits[rows - y][columns - x] = x === y
                }
            }
        }
        return bits
    }

    /**
     * Lists the places of a word that is split between the corners.
     * @param {number} row Row that the way has reached.
     * @param {number} column Column that the way has reached.
     * @param {number} rows Rows of data.
     * @param {number} columns Columns of data.
     * @returns {number[][] | null}
     */
    static #corner(row, column, rows, columns) {
        const [bottom, right] = [rows - 1, columns - 1]
        if (row === rows && column === 0) {
            return [
                [bottom, 0],
                [bottom, 1],
                [bottom, 2],
                [0, right - 1],
                [0, right],
                [1, right],
                [2, right],
                [3, right]
            ]
        }
        if (row === rows - 2 && column === 0 && columns % 8) {
            return [
                [bottom - 2, 0],
                [bottom - 1, 0],
                [bottom, 0],
                ...(columns % 8 === 4
                    ? [
                          [0, right - 1],
                          [0, right],
                          [1, right],
                          [2, right],
                          [3, right]
                      ]
                    : [
                          [0, right - 3],
                          [0, right - 2],
                          [0, right - 1],
                          [0, right],
                          [1, right]
                      ])
            ]
        }
        if (row === rows + 4 && column === 2 && columns % 8 === 0) {
            return [
                [bottom, 0],
                [bottom, right],
                [0, right - 2],
                [0, right - 1],
                [0, right],
                [1, right - 2],
                [1, right - 1],
                [1, right]
            ]
        }
        return null
    }
}
