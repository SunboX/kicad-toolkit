// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../../src/parser.mjs'
import {
    CircuitJsonKicadProjectExporter,
    KicadSymbolLibraryParser
} from '../../src/legacy-parser.mjs'

const FILLED = '(fill (type background))'
const UNFILLED = '(fill (type none))'

/**
 * Writes the effects of a text.
 * @param {string} [justify] Alignment, or nothing for a text that states none.
 * @param {string} [extra] Further settings.
 * @returns {string}
 */
function effects(justify = '', extra = '') {
    return `(effects (font (size 1.27 1.27))
        ${justify && `(justify ${justify})`} ${extra})`
}

/**
 * Writes a stroke.
 * @param {number} [width] Width in millimeters.
 * @param {string} [type] Line type.
 * @returns {string}
 */
function stroke(width = 0.254, type = 'default') {
    return `(stroke (width ${width}) (type ${type}))`
}

/**
 * Writes a pin.
 * @param {string} name Name of the pin.
 * @param {string} number Number of the pin.
 * @param {string} at Connection point and angle.
 * @param {{ length?: number, shape?: string, extra?: string }} [options] Further settings.
 * @returns {string}
 */
function pin(name, number, at, options = {}) {
    const { length = 2.54, shape = 'line', extra = '' } = options
    return `(pin passive ${shape} (at ${at}) (length ${length}) ${extra}
        (name "${name}" ${effects()}) (number "${number}" ${effects()}))`
}

/**
 * Writes a symbol.
 * @param {string} name Name of the symbol.
 * @param {string} units Sub-symbols.
 * @param {string} [settings] Settings of the symbol.
 * @param {string} [fields] Fields after the footprint.
 * @returns {string}
 */
function symbol(name, units, settings = '', fields = '') {
    return `(symbol "${name}" ${settings}
        (property "Reference" "U" (at -5.08 6.35 0) ${effects('left')})
        (property "Value" "${name}" (at 5.08 -6.35 0) ${effects('right top')})
        (property "Footprint" "Made:LAND" (at 0 0 0)
            ${effects('', '(hide yes)')})
        ${fields} ${units})`
}

/**
 * Writes a library.
 * @param {...string} symbols Symbols.
 * @returns {string}
 */
function library(...symbols) {
    return `(kicad_symbol_lib (version 20241209) (generator "made")
        ${symbols.join('\n')})`
}

/**
 * Reads a library as rows.
 * @param {string} data Content of the library.
 * @returns {object[]}
 */
function rowsOf(data) {
    return Parser.parse({ fileName: 'made.kicad_sym', data }).model
}

/**
 * Exports rows as a KiCad library.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string}
 */
function exported(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_sym'))
    return new TextDecoder().decode(entry.bytes)
}

/**
 * Lists the pins of every symbol of a library.
 * @param {string} data Content of the library.
 * @returns {Record<string, object[]>}
 */
function pinsOf(data) {
    return Object.fromEntries(
        KicadSymbolLibraryParser.parse(data).symbols.map((entry) => [
            entry.name,
            entry.pins
                .map(({ name, number, at, orientation, length, hidden }) => ({
                    name: name === '~' ? '' : name,
                    number,
                    at: [at.x, at.y].map((value) => Number(value.toFixed(4))),
                    orientation,
                    length: Number(length.toFixed(4)),
                    hidden
                }))
                .sort(
                    (first, second) =>
                        first.at[0] - second.at[0] || first.at[1] - second.at[1]
                )
        ])
    )
}

/**
 * Lists the fields of the first symbol of a library.
 * @param {string} data Content of the library.
 * @returns {Record<string, object>}
 */
function fieldsOf(data) {
    const [{ propertyRows }] = KicadSymbolLibraryParser.parse(data).symbols
    return Object.fromEntries(
        propertyRows.map(({ name, value, at, hidden, hAlign, vAlign }) => [
            name,
            hidden
                ? { value }
                : { value, at: [at.x, at.y, at.rotation], hAlign, vAlign }
        ])
    )
}

/**
 * Describes a row without its ids, which the export writes anew.
 * @param {unknown} value Row or a part of it.
 * @returns {unknown}
 */
function withoutIds(value) {
    if (typeof value === 'number') return Math.round(value * 10000) / 10000
    if (Array.isArray(value)) return value.map(withoutIds)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => !/(?:^|_)ids?$/u.test(key))
            .sort(([first], [second]) => (first < second ? -1 : 1))
            .map(([key, entry]) => [key, withoutIds(entry)])
    )
}

/**
 * Describes all rows but the statistics of the reader.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function described(rows) {
    return rows
        .filter(({ type }) => type !== 'source_project_metadata')
        .map((row) => JSON.stringify(withoutIds(row)))
        .sort()
}

test('Pins of a library symbol come back around the origin of the symbol', () => {
    const source = library(
        symbol(
            'SIDES',
            `(symbol "SIDES_0_1" (rectangle (start -2.54 5.08) (end 7.62 -3.81)
                ${stroke()} ${FILLED}))
            (symbol "SIDES_1_1" ${pin('IN', 'A3', '-5.08 2.54 0')}
                ${pin('EN', 'B1', '-5.08 0 0', { extra: '(hide yes)' })}
                ${pin('~', '6', '-3.81 -2.54 0', { length: 1.27 })}
                ${pin('UP', '4', '2.54 7.62 270')}
                ${pin('GND', '5', '2.54 -7.62 90', { length: 3.81 })}
                ${pin('Q', '7', '11.43 0 180', { length: 3.81 })})`,
            '(pin_names (offset 1.016))'
        )
    )
    const back = exported(rowsOf(source))

    assert.deepEqual(pinsOf(back), pinsOf(source))
    assert.match(
        back,
        /\(rectangle\s+\(start -2\.54 -3\.81\)\s+\(end 7\.62 5\.08\)/u
    )
    assert.match(back, /\(pin_names\s+\(offset 1\.016\)\)/u)
})

test('Hidden pins at the corners of a body leave its outline alone', () => {
    const hidden = { length: 0, extra: '(hide yes)' }
    const source = library(
        symbol(
            'GATE',
            `(symbol "GATE_0_0" ${pin('VP', '14', '-3.81 3.81 270', hidden)}
                ${pin('VN', '7', '-3.81 -3.81 90', hidden)})
            (symbol "GATE_0_1" (polyline (pts (xy -3.81 3.81)
                (xy -3.81 -3.81) (xy 3.81 0) (xy -3.81 3.81))
                ${stroke()} ${FILLED}))
            (symbol "GATE_1_1" ${pin('D', '2', '-6.35 0 0')}
                ${pin('Q', '3', '6.35 0 180')})`
        )
    )
    const rows = rowsOf(source)
    const back = exported(rows)

    assert.deepEqual(pinsOf(back), pinsOf(source))
    // The numbers of the other pins stay visible.
    assert.doesNotMatch(back, /\(pin_numbers\s+hide\)/u)
    assert.deepEqual(described(rowsOf(back)), described(rows))
})

test('Pins without a number come back without one', () => {
    const source = library(
        symbol(
            'BARE',
            `(symbol "BARE_0_1" (rectangle (start -2.54 3.81) (end 2.54 -3.81)
                ${stroke()} ${FILLED}))
            (symbol "BARE_1_1" ${pin('NC', '', '-5.08 2.54 0')}
                ${pin('NC', '', '-5.08 0 0')} ${pin('~', '', '-5.08 -2.54 0')}
                ${pin('B', '', '5.08 0 180')})`
        ),
        symbol(
            'MIXED',
            `(symbol "MIXED_1_1" ${pin('A', '2', '-5.08 2.54 0')}
                ${pin('NC', '', '-5.08 0 0')}
                ${pin('NC', '', '-5.08 -2.54 0')} ${pin('7', '', '5.08 0 180')})`
        )
    )
    const rows = rowsOf(source)
    const text = exported(rows)

    // Neither the place of a pin in its symbol nor its name is a number.
    assert.deepEqual(
        rows
            .filter((row) => row.type === 'source_port')
            .filter((row) => 'pin_number' in row || 'port_hints' in row)
            .map((row) => [row.name, row.pin_number]),
        [['A', 2]]
    )
    assert.deepEqual(pinsOf(text), pinsOf(source))
    assert.doesNotMatch(text, /\(pin_numbers\s+hide\)/u)
})

test('Shapes and texts of a library symbol come back as they were', () => {
    const rows = rowsOf(
        library(
            symbol(
                'SHAPES',
                `(symbol "SHAPES_0_1"
                    (rectangle (start -2.54 5.08) (end 7.62 -3.81)
                        ${stroke()} ${FILLED})
                    (polyline (pts (xy -1.27 3.81) (xy 1.27 3.81)
                        (xy -1.27 1.27) (xy -1.27 3.81)) ${stroke()}
                        (fill (type outline)))
                    (polyline (pts (xy 0 -2.54) (xy 2.54 -1.27)
                        (xy 3.81 -2.54)) ${stroke(0.1524, 'dash')} ${UNFILLED})
                    (circle (center 5.08 2.54) (radius 1.27) ${stroke(0)}
                        (fill (type color) (color 40 160 60 1)))
                    (arc (start 3.81 0) (mid 5.08 1.27) (end 6.35 0)
                        ${stroke()} ${UNFILLED})
                    (text "UPWARDS" (at 1.27 -3 900) ${effects('left bottom')})
                    (text "MIDDLE" (at 3 4 0) ${effects()}))
                (symbol "SHAPES_1_1" ${pin('IN', '1', '-5.08 2.54 0')})`
            )
        )
    )

    assert.deepEqual(described(rowsOf(exported(rows))), described(rows))
})

test('The units of a library symbol keep their own shapes and pins', () => {
    const rows = rowsOf(
        library(
            symbol(
                'TWO',
                `(symbol "TWO_0_1" (circle (center 0 0) (radius 0.635)
                    ${stroke()} ${UNFILLED}))
                (symbol "TWO_1_1" (rectangle (start -3.81 2.54)
                    (end 3.81 -2.54) ${stroke()} ${FILLED})
                    ${pin('A', '1', '-6.35 0 0')} ${pin('Y', '2', '6.35 0 180')})
                (symbol "TWO_2_1" (polyline (pts (xy -3.81 2.54) (xy 3.81 0)
                    (xy -3.81 -2.54) (xy -3.81 2.54)) ${stroke()} ${FILLED})
                    ${pin('A', '3', '-6.35 0 0')} ${pin('Y', '4', '6.35 0 180')})`
            )
        )
    )

    assert.deepEqual(described(rowsOf(exported(rows))), described(rows))
})

test('Fields of a library symbol come back with their looks', () => {
    const source = library(
        symbol(
            'FIELDS',
            `(symbol "FIELDS_1_1" ${pin('A', '1', '-5.08 0 0')})`,
            '',
            `(property "Datasheet" "https://example.test/a.pdf" (at 0 0 0)
                ${effects('', '(hide yes)')})
            (property "Description" "Made-up part" (at 0 0 0)
                ${effects('', '(hide yes)')})
            (property "Order" "" (at 0 0 0) ${effects('', '(hide yes)')})
            (property "Tolerance" "1 %" (at 9 6 90) ${effects('left bottom')})`
        )
    )
    const expected = {
        Reference: {
            value: 'U',
            at: [-5.08, 6.35, 0],
            hAlign: 'left',
            vAlign: 'center'
        },
        Value: {
            value: 'FIELDS',
            at: [5.08, -6.35, 0],
            hAlign: 'right',
            vAlign: 'top'
        },
        Footprint: { value: 'Made:LAND' },
        Datasheet: { value: 'https://example.test/a.pdf' },
        Description: { value: 'Made-up part' },
        Tolerance: {
            value: '1 %',
            at: [9, 6, 90],
            hAlign: 'left',
            vAlign: 'bottom'
        }
    }

    const { Order: empty, ...stated } = fieldsOf(source)
    assert.deepEqual(empty, { value: '' })
    assert.deepEqual(stated, expected)
    const { Order: emptyBack = empty, ...back } = fieldsOf(
        exported(rowsOf(source))
    )
    assert.deepEqual(emptyBack, empty)
    assert.deepEqual(back, expected)
})

test('Symbols whose names differ only in their signs stay apart', () => {
    const source = library(
        ...['+3V3', '-3V3', '3V3'].map((name, index) =>
            symbol(
                name,
                `(symbol "${name}_1_1" ${pin('P' + index, '1', `${index} 0 0`)})`
            )
        )
    )

    assert.deepEqual(pinsOf(exported(rowsOf(source))), pinsOf(source))
})
