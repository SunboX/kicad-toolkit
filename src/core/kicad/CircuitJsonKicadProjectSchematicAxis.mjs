// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicExtent as Extent } from './CircuitJsonKicadProjectSchematicExtent.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const DOWN = 'down'
const UP = 'up'
const TOP_SIDES = new Set(['top', 'up', 'north'])
const BOTTOM_SIDES = new Set(['bottom', 'down', 'south'])
// Rounding must not decide which of two places lies higher.
const SMALLEST_STEP = 0.001
// Direction in the schematics of known software, as it names itself.
const KNOWN_SOFTWARE = [
    { name: /\btscircuit\b/iu, direction: UP },
    { name: /^(?:kicad|altium designer)$/iu, direction: DOWN }
]

/**
 * Tells in which direction `y` counts in the schematic rows of a document.
 *
 * CircuitJSON does not state it. The toolkits write sheets with `y` pointing
 * down, tscircuit writes them with `y` pointing up, and a document names the
 * software that wrote it. All name the sides of a symbol the way a reader sees
 * them, so the rows of other software tell the direction as well: a pin at the
 * top has a smaller `y` than the middle of its symbol only where `y` points
 * down.
 */
export class CircuitJsonKicadProjectSchematicAxis {
    /**
     * Resolves the direction of `y`. Known software decides alone, because a
     * document can hold a single part whose only pin faces its own body. Rows
     * without any hint are read as the toolkits write and draw them.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {'down' | 'up'}
     */
    static direction(elements) {
        const software = Utils.softwareName(elements)
        const known = KNOWN_SOFTWARE.find(({ name }) => name.test(software))
        if (known) return known.direction

        const balance = [
            ...CircuitJsonKicadProjectSchematicAxis.#symbolHints(elements),
            ...CircuitJsonKicadProjectSchematicAxis.#labelHints(elements),
            ...CircuitJsonKicadProjectSchematicAxis.#tableHints(elements)
        ].reduce((sum, hint) => sum + hint, 0)
        return balance < 0 ? UP : DOWN
    }

    /**
     * Compares pins at the top or bottom with the middle of their symbol.
     * Every symbol has one vote, so an unusual one with many pins cannot
     * decide alone. A pin without a line has none, because nobody sees where
     * it faces, and KiCad libraries have some that face away from their side.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {number[]} One for down and minus one for up.
     */
    static #symbolHints(elements) {
        const owners = new Map()
        for (const element of elements) {
            if (!Utils.text(element?.type).startsWith('schematic_')) continue
            const key =
                Utils.text(element.schematic_sheet_symbol_id) ||
                Utils.text(element.schematic_component_id) ||
                Utils.text(element.schematic_symbol_id)
            if (!key) continue
            if (!owners.has(key)) owners.set(key, [])
            owners.get(key).push(element)
        }

        return [...owners.values()].map((rows) => {
            const ports = rows.filter(
                (row) =>
                    row.type === 'schematic_port' &&
                    CircuitJsonKicadProjectSchematicAxis.#side(row) &&
                    CircuitJsonKicadProjectSchematicAxis.#hasLine(row)
            )
            if (!ports.length) return 0
            const middle = CircuitJsonKicadProjectSchematicAxis.#middle(rows)
            if (middle === null) return 0
            const balance = ports.reduce(
                (sum, port) =>
                    sum +
                    CircuitJsonKicadProjectSchematicAxis.#hint(
                        CircuitJsonKicadProjectSchematicAxis.#side(port),
                        Utils.point(port)?.y,
                        middle
                    ),
                0
            )
            return Math.sign(balance)
        })
    }

    /**
     * Compares the middle of net labels with the point they are attached at.
     * The side names the edge of the label that is attached.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {number[]} One for down and minus one for up.
     */
    static #labelHints(elements) {
        return elements
            .filter((element) => element?.type === 'schematic_net_label')
            .map((label) =>
                CircuitJsonKicadProjectSchematicAxis.#hint(
                    CircuitJsonKicadProjectSchematicAxis.#sideSign(
                        label.anchor_side
                    ),
                    Utils.point(label.anchor_position)?.y,
                    Utils.point(label.center)?.y
                )
            )
    }

    /**
     * Compares the first and the last row of every table.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {number[]} One for down and minus one for up.
     */
    static #tableHints(elements) {
        const tables = new Map()
        for (const element of elements) {
            if (element?.type !== 'schematic_table_cell') continue
            const row = Number(element.start_row_index)
            const y = Utils.point(element)?.y
            if (!Number.isFinite(row) || y === undefined) continue
            const key = Utils.text(element.schematic_table_id)
            const table = tables.get(key) || { first: null, last: null }
            if (!table.first || row < table.first.row) table.first = { row, y }
            if (!table.last || row > table.last.row) table.last = { row, y }
            tables.set(key, table)
        }
        return [...tables.values()].map(({ first, last }) =>
            first.row === last.row
                ? 0
                : CircuitJsonKicadProjectSchematicAxis.#hint(
                      -1,
                      first.y,
                      last.y
                  )
        )
    }

    /**
     * Reads the vertical side of a port.
     * @param {object} port Schematic port row.
     * @returns {number} Minus one for the top, one for the bottom, or zero.
     */
    static #side(port) {
        return CircuitJsonKicadProjectSchematicAxis.#sideSign(
            port.side_of_component || port.facing_direction
        )
    }

    /**
     * Tells whether a port states the length of a line.
     * @param {object} port Schematic port row.
     * @returns {boolean}
     */
    static #hasLine(port) {
        return [
            port.pin_length,
            port.length,
            port.distance_from_component_edge,
            port.sch_stem_length,
            port.schStemLength,
            port.stem_length
        ].some((length) => Utils.number(length, 0) > 0)
    }

    /**
     * Reads a vertical side.
     * @param {unknown} value Side or direction.
     * @returns {number} Minus one for the top, one for the bottom, or zero.
     */
    static #sideSign(value) {
        const side = Utils.text(value).toLowerCase()
        if (TOP_SIDES.has(side)) return -1
        return BOTTOM_SIDES.has(side) ? 1 : 0
    }

    /**
     * Tells which direction fits to a point at a named side of a middle.
     * @param {number} side Side of the point as a sign.
     * @param {number | undefined} y Place of the point.
     * @param {number | undefined} middle Place of the middle.
     * @returns {number} One for down, minus one for up, or zero.
     */
    static #hint(side, y, middle) {
        const distance = Number(y) - Number(middle)
        if (!side || !(Math.abs(distance) > SMALLEST_STEP)) return 0
        return Math.sign(distance) * side
    }

    /**
     * Resolves the middle of a symbol. The center of a placed symbol is its
     * origin, which may lie anywhere, unless the row states a box around it.
     * @param {object[]} rows Rows of one symbol.
     * @returns {number | null}
     */
    static #middle(rows) {
        const box = rows.find(
            (row) =>
                ['schematic_component', 'schematic_sheet_symbol'].includes(
                    row.type
                ) && Utils.number(row.size?.height ?? row.height, 0) > 0
        )
        const center = box ? Utils.point(box) : null
        if (center) return center.y
        const bounds = Extent.bounds(
            rows.filter((row) =>
                [
                    'schematic_port',
                    'schematic_rect',
                    'schematic_box',
                    'schematic_circle',
                    'schematic_arc',
                    'schematic_line',
                    'schematic_path'
                ].includes(row.type)
            )
        )
        return bounds ? (bounds.minY + bounds.maxY) / 2 : null
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicAxis.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicAxis)
