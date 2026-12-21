// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const NESTED_NAME = /_(\d+)_(\d+)$/u
const LETTER_COUNT = 26
const FIRST_LETTER = 65
// KiCad counts whatever names no unit as part of the first unit in the first
// body style.
const FIRST = Object.freeze({ unit: 1, convert: 1 })

/**
 * Tells which unit and which body style the parts of a library symbol belong
 * to. KiCad nests them in symbols whose names end with both numbers. Zero
 * stands for every unit or for every body style.
 */
export class KicadSymbolUnits {
    /**
     * Returns the first unit in the first body style.
     * @returns {{ unit: 1, convert: 1 }}
     */
    static get first() {
        return FIRST
    }

    /**
     * Reads the unit and the body style from the name of a nested symbol.
     * @param {unknown} name Name of a nested symbol, such as `GATE_2_1`.
     * @returns {{ unit: number, convert: number } | null}
     */
    static fromName(name) {
        const match = NESTED_NAME.exec(String(name ?? ''))
        return match
            ? { unit: Number(match[1]), convert: Number(match[2]) }
            : null
    }

    /**
     * Collects the content that one unit of a library symbol shows in one body
     * style, first what the symbol holds itself.
     * @param {Array | undefined} symbol Library symbol node.
     * @param {{ unit?: number, convert?: number }} selection Unit and body style.
     * @returns {Array[]} Nodes in file order.
     */
    static nodes(symbol, selection) {
        const drawn = {
            unit: Number(selection.unit || FIRST.unit),
            convert: Number(selection.convert || FIRST.convert)
        }
        const nested = KicadSymbolUnits.#nested(symbol)
        return [{ node: symbol, part: FIRST }, ...nested]
            .filter(({ part }) => KicadSymbolUnits.isDrawn(part, drawn))
            .flatMap(({ node }) => (Array.isArray(node) ? node : []))
            .filter((entry) => Array.isArray(entry) && entry[0] !== 'symbol')
    }

    /**
     * Counts the units of a library symbol. KiCad numbers them from one, so
     * the highest number counts, even if the file leaves out others.
     * @param {Array | undefined} symbol Library symbol node.
     * @returns {number}
     */
    static count(symbol) {
        const numbers = KicadSymbolUnits.#nested(symbol).map(
            ({ part }) => part.unit
        )
        return Math.max(FIRST.unit, ...numbers)
    }

    /**
     * Checks whether a part belongs to the drawing of one unit in one body
     * style.
     * @param {{ unit?: number, convert?: number }} part Unit and body style of the part.
     * @param {{ unit: number, convert: number }} selection Drawn unit and body style.
     * @returns {boolean}
     */
    static isDrawn(part, selection) {
        const { unit = FIRST.unit, convert = FIRST.convert } = part
        return (
            [0, selection.unit].includes(unit) &&
            [0, selection.convert].includes(convert)
        )
    }

    /**
     * Checks whether a part belongs to the first body style of any unit.
     * @param {{ convert?: number }} part Body style of the part.
     * @returns {boolean}
     */
    static isInFirstStyle({ convert = FIRST.convert }) {
        return convert <= FIRST.convert
    }

    /**
     * Lists the numbers of the units a parsed library symbol names. The first
     * unit exists in every symbol.
     * @param {{ units?: { unit?: number }[] }} symbol Parsed library symbol.
     * @returns {number[]} Numbers in ascending order.
     */
    static numbers(symbol) {
        const numbers = (symbol.units || [])
            .map(({ unit }) => unit)
            .filter((unit) => unit > 0)
        return [...new Set([FIRST.unit, ...numbers])].sort((a, b) => a - b)
    }

    /**
     * Returns what one unit of a parsed library symbol shows in the first body
     * style. Every part keeps its position in the symbol as `index`.
     * @param {Record<string, any>} symbol Parsed library symbol.
     * @param {number} unit Number of the unit.
     * @returns {Record<string, any>} Symbol with the parts of the unit only.
     */
    static drawing(symbol, unit) {
        const selection = { ...FIRST, unit }
        const shown = (parts) =>
            Array.isArray(parts)
                ? parts.flatMap((part, index) =>
                      KicadSymbolUnits.isDrawn(part, selection)
                          ? [{ ...part, index }]
                          : []
                  )
                : []
        return {
            ...symbol,
            pins: shown(symbol.pins),
            graphics: Object.fromEntries(
                Object.entries(symbol.graphics || {}).map(
                    ([family, shapes]) => [family, shown(shapes)]
                )
            ),
            texts: shown(symbol.texts),
            textBoxes: shown(symbol.textBoxes)
        }
    }

    /**
     * Returns the letters KiCad puts behind the reference of a unit: A to Z,
     * then AA, AB, and so on.
     * @param {number} unit Number of the unit, counted from one.
     * @returns {string}
     */
    static letters(unit) {
        let letters = ''
        for (let rest = unit; rest > 0; ) {
            const index = (rest - 1) % LETTER_COUNT
            letters = String.fromCharCode(FIRST_LETTER + index) + letters
            rest = (rest - 1 - index) / LETTER_COUNT
        }
        return letters
    }

    /**
     * Lists the nested symbols of a library symbol whose names tell what they
     * belong to.
     * @param {Array | undefined} symbol Library symbol node.
     * @returns {{ node: Array, part: { unit: number, convert: number } }[]}
     */
    static #nested(symbol) {
        if (!Array.isArray(symbol)) return []
        return symbol
            .filter((node) => Array.isArray(node) && node[0] === 'symbol')
            .map((node) => ({ node, part: KicadSymbolUnits.fromName(node[1]) }))
            .filter(({ part }) => part)
    }
}

Object.freeze(KicadSymbolUnits.prototype)
Object.freeze(KicadSymbolUnits)
