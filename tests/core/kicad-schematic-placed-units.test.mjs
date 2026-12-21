// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../../src/parser.mjs'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'
import { SchematicSvgRenderer } from '../../src/renderers.mjs'

const FILE_NAME = 'made-units.kicad_sch'
const LINE = '(stroke (width 0.254) (type default)) (fill (type none))'
const FONT = '(effects (font (size 1.27 1.27)))'

/**
 * Returns a made-up KiCad uuid.
 * @param {number} number Running number.
 * @returns {string}
 */
function uuid(number) {
    return `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`
}

/**
 * Writes one pin of a library symbol.
 * @param {string} number Pin number.
 * @param {number} x Connection point x.
 * @param {number} y Connection point y.
 * @param {number} angle Direction from the connection point to the body.
 * @param {number} length Length of the pin line.
 * @param {string} [flags] Further pin settings.
 * @returns {string}
 */
function pin(number, x, y, angle, length, flags = '') {
    return `(pin passive line (at ${x} ${y} ${angle}) (length ${length}) ${flags}
        (name "P${number}" ${FONT}) (number "${number}" ${FONT}))`
}

/**
 * Places one unit of a library symbol on the sheet.
 * @param {number} number Running number of its uuid.
 * @param {string} name Library symbol name.
 * @param {string} reference Reference of the part.
 * @param {number} unit Unit number.
 * @param {number} x Placement x.
 * @param {number} y Placement y.
 * @returns {string}
 */
function place(number, name, reference, unit, x, y) {
    return `(symbol (lib_id "Made:${name}") (at ${x} ${y} 0) (unit ${unit})
        (in_bom yes) (on_board yes) (uuid "${uuid(number)}")
        (property "Reference" "${reference}" (at ${x} ${y - 10} 0) ${FONT})
        (property "Value" "${name}" (at ${x} ${y + 10} 0) ${FONT}))`
}

/**
 * Builds a made KiCad sheet. SOLO is a part of one unit with a drawn pin, a
 * hidden pin and a pin without length. PAIR is a part in two units with one
 * pin each. The three hierarchical sheets name their fields in the spelling of
 * current files, in the one of older files, and in other letter case.
 * @returns {string} KiCad schematic source.
 */
function sheetSource() {
    return `(kicad_sch (version 20231120) (generator "made") (uuid "${uuid(1)}")
        (paper "A4")
        (lib_symbols
            (symbol "Made:SOLO" (in_bom yes) (on_board yes)
                (property "Reference" "U" (at 0 0 0) ${FONT})
                (property "Value" "SOLO" (at 0 0 0) ${FONT})
                (symbol "SOLO_1_1"
                    (rectangle (start -7.62 7.62) (end 7.62 -7.62) ${LINE})
                    ${pin('1', -10.16, 2.54, 0, 2.54)}
                    ${pin('2', 10.16, 2.54, 180, 2.54, 'hide')}
                    ${pin('3', 7.62, -2.54, 180, 0)}
                )
            )
            (symbol "Made:PAIR" (in_bom yes) (on_board yes)
                (property "Reference" "U" (at 0 0 0) ${FONT})
                (property "Value" "PAIR" (at 0 0 0) ${FONT})
                (symbol "PAIR_1_1"
                    (rectangle (start -5.08 5.08) (end 5.08 -5.08) ${LINE})
                    ${pin('1', -7.62, 0, 0, 2.54)}
                )
                (symbol "PAIR_2_1"
                    (rectangle (start -5.08 5.08) (end 5.08 -5.08) ${LINE})
                    ${pin('2', 7.62, 0, 180, 2.54)}
                )
            )
        )
        ${place(11, 'SOLO', 'U1', 1, 50, 50)}
        ${place(12, 'PAIR', 'U2', 1, 50, 120)}
        ${place(13, 'PAIR', 'U2', 2, 150, 120)}
        (sheet (at 220 30) (size 40 30)
            (stroke (width 0.1524) (type solid)) (fill (color 0 0 0 0.0))
            (uuid "${uuid(20)}")
            (property "Sheetname" "CHILD" (at 220 29 0) ${FONT})
            (property "Sheetfile" "child.kicad_sch" (at 220 61 0) ${FONT})
        )
        (sheet (at 220 80) (size 30 20)
            (stroke (width 0) (type solid)) (fill (color 0 0 0 0.0))
            (uuid "${uuid(21)}")
            (property "Sheet name" "OLDER" (id 0) (at 220 79 0) ${FONT})
            (property "Sheet file" "older.kicad_sch" (id 1) (at 220 101 0) ${FONT})
        )
        (sheet (at 220 120) (size 25 15)
            (uuid "${uuid(22)}")
            (property "SHEETNAME" "LOUD" (at 220 119 0) ${FONT})
            (property "sheetfile" "loud.kicad_sch" (at 220 136 0) ${FONT})
        )
        (sheet_instances (path "/" (page "1")))
    )`
}

/**
 * Parses the made sheet into canonical CircuitJSON rows.
 * @returns {object[]}
 */
function canonicalRows() {
    return Parser.parse({ fileName: FILE_NAME, data: sheetSource() }).model
}

/**
 * Encodes text as an ArrayBuffer.
 * @param {string} source Text.
 * @returns {ArrayBuffer}
 */
function bytesFor(source) {
    const buffer = Buffer.from(source, 'utf8')
    return buffer.buffer.slice(
        buffer.byteOffset,
        buffer.byteOffset + buffer.byteLength
    )
}

/**
 * Returns the rows of one type.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} type Row type.
 * @returns {object[]}
 */
function rowsOf(rows, type) {
    return rows.filter((row) => row.type === type)
}

/**
 * Returns the schematic port of one pin of one part.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} reference Reference of the part.
 * @param {string} pinNumber Pin number.
 * @returns {object}
 */
function portOf(rows, reference, pinNumber) {
    const parts = new Map(
        rowsOf(rows, 'source_component').map((row) => [
            row.source_component_id,
            row.name
        ])
    )
    const sourcePort = rowsOf(rows, 'source_port').find(
        (row) =>
            parts.get(row.source_component_id) === reference &&
            String(row.pin_number) === pinNumber
    )
    assert.ok(sourcePort, `missing pin ${reference}.${pinNumber}`)
    const port = rowsOf(rows, 'schematic_port').find(
        (row) => row.source_port_id === sourcePort.source_port_id
    )
    assert.ok(port, `missing schematic port ${reference}.${pinNumber}`)
    return port
}

/**
 * Returns the point where a drawn pin ends away from its body.
 * @param {object} port Schematic port.
 * @returns {{ x: number, y: number }}
 */
function outerEnd(port) {
    const steps = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] }
    const [dx, dy] = steps[port.facing_direction]
    return {
        x: Number((port.center.x + dx * port.pin_length).toFixed(4)),
        y: Number((port.center.y + dy * port.pin_length).toFixed(4))
    }
}

/**
 * Returns the schematic component that draws a rectangle at one point.
 * @param {object[]} rows CircuitJSON rows.
 * @param {number} x Rectangle center x.
 * @param {number} y Rectangle center y.
 * @returns {string | undefined}
 */
function rectangleOwner(rows, x, y) {
    return rowsOf(rows, 'schematic_rect').find(
        (row) =>
            Math.abs(row.center.x - x) < 1e-6 &&
            Math.abs(row.center.y - y) < 1e-6
    )?.schematic_component_id
}

test('KiCad units of one part are drawn as schematic components of their own', () => {
    const rows = canonicalRows()
    const sources = rowsOf(rows, 'source_component')
    const drawn = rowsOf(rows, 'schematic_component')
    const pair = sources.filter((row) => row.name === 'U2')
    const units = drawn.filter(
        (row) => row.source_component_id === pair[0]?.source_component_id
    )
    const solo = drawn.find(
        (row) =>
            row.source_component_id ===
            sources.find((source) => source.name === 'U1').source_component_id
    )

    assert.equal(pair.length, 1)
    assert.equal(sources.length, 2)
    assert.equal(drawn.length, 3)
    assert.equal(units.length, 2)
    assert.equal(
        new Set(drawn.map((row) => row.schematic_component_id)).size,
        drawn.length
    )
    assert.match(solo.schematic_component_id, /_schematic_component_u1$/u)
    assert.match(units[0].schematic_component_id, /_schematic_component_u2$/u)
    assert.notEqual(
        units[1].schematic_component_id,
        units[0].schematic_component_id
    )
    assert.deepEqual(units[0].center, { x: 50, y: 120 })
    assert.deepEqual(units[1].center, { x: 150, y: 120 })
    assert.equal(rectangleOwner(rows, 50, 120), units[0].schematic_component_id)
    assert.equal(
        rectangleOwner(rows, 150, 120),
        units[1].schematic_component_id
    )
    assert.equal(rectangleOwner(rows, 50, 50), solo.schematic_component_id)
})

test('KiCad pins name the unit that draws them and the length of their line', () => {
    const rows = canonicalRows()
    const units = rowsOf(rows, 'schematic_component')
    const ownerOf = (x) =>
        units.find((row) => row.center.x === x && row.center.y === 120)
            .schematic_component_id
    const drawnPin = portOf(rows, 'U1', '1')
    const hiddenPin = portOf(rows, 'U1', '2')
    const shortPin = portOf(rows, 'U1', '3')
    const firstUnitPin = portOf(rows, 'U2', '1')
    const secondUnitPin = portOf(rows, 'U2', '2')

    assert.equal(firstUnitPin.schematic_component_id, ownerOf(50))
    assert.equal(secondUnitPin.schematic_component_id, ownerOf(150))
    assert.equal(
        drawnPin.schematic_component_id,
        hiddenPin.schematic_component_id
    )
    assert.ok(drawnPin.schematic_component_id)

    // The port stands at the body. The pin line reaches the point where
    // KiCad connects wires, the position that the library gives the pin.
    assert.equal(drawnPin.pin_length, 2.54)
    assert.deepEqual(drawnPin.center, { x: 42.38, y: 47.46 })
    assert.deepEqual(outerEnd(drawnPin), { x: 39.84, y: 47.46 })
    assert.deepEqual(outerEnd(firstUnitPin), { x: 42.38, y: 120 })
    assert.deepEqual(outerEnd(secondUnitPin), { x: 157.62, y: 120 })

    // A hidden pin draws no line, and a pin without length has none to state.
    assert.equal(Object.hasOwn(hiddenPin, 'pin_length'), false)
    assert.equal(Object.hasOwn(shortPin, 'pin_length'), false)
    assert.equal(
        shortPin.schematic_component_id,
        drawnPin.schematic_component_id
    )
})

test('KiCad sheet symbols are outlined with the width of their stroke', () => {
    // The sheets keep the order of the file.
    const sheets = rowsOf(canonicalRows(), 'schematic_sheet_symbol')
    const native = KicadParser.parseArrayBuffer(
        FILE_NAME,
        bytesFor(sheetSource())
    )

    assert.deepEqual(
        sheets.map((sheet) => [sheet.width, sheet.height]),
        [
            [40, 30],
            [30, 20],
            [25, 15]
        ]
    )
    assert.equal(sheets[0].stroke_width, 0.1524)
    // KiCad writes width zero, or no stroke at all, for the default width.
    assert.equal(sheets[1].stroke_width, 0.15)
    assert.equal(sheets[2].stroke_width, 0.15)
    assert.deepEqual(
        native.schematic.sheetSymbols.map((sheet) => sheet.lineWidth),
        [0.1524, 0, 0.15]
    )
})

test('KiCad sheet symbols read their name and file in every spelling', () => {
    const rows = canonicalRows()
    const native = KicadParser.parseArrayBuffer(
        FILE_NAME,
        bytesFor(sheetSource())
    )
    const expected = [
        { name: 'CHILD', file: 'child.kicad_sch' },
        { name: 'OLDER', file: 'older.kicad_sch' },
        { name: 'LOUD', file: 'loud.kicad_sch' }
    ]

    assert.deepEqual(
        native.schematic.sheetSymbols.map((sheet) => ({
            name: sheet.name,
            file: sheet.fileName
        })),
        expected
    )
    assert.deepEqual(
        rowsOf(rows, 'schematic_sheet_symbol').map((row) => ({
            name: row.name,
            file: row.source_file_name
        })),
        expected
    )

    const svg = SchematicSvgRenderer.render(native)
    assert.equal(svg.includes('>CHILD<'), true)
    assert.equal(svg.includes('>LOUD<'), true)
    assert.equal(/Sheet \d/u.test(svg), false)
})

test('KiCad export keeps the artwork of every unit of a part', () => {
    const result = CircuitJsonKicadProjectExporter.export(canonicalRows(), {
        projectName: 'made'
    })
    const library = result.entries.find((entry) =>
        entry.path.endsWith('.kicad_sym')
    )
    assert.ok(library, 'missing exported symbol library')
    const tree = SExpressionParser.parse(
        new TextDecoder().decode(library.bytes)
    )
    const part = SExpressionTree.children(tree, 'symbol').find(
        (symbol) => symbol[1] === 'U2'
    )
    assert.ok(part, 'missing exported symbol of U2')
    const bodies = SExpressionTree.children(part, 'symbol').map((unit) => [
        unit[1],
        SExpressionTree.children(unit, 'rectangle').filter(
            (rectangle) =>
                SExpressionTree.numberValue(
                    SExpressionTree.child(
                        SExpressionTree.child(rectangle, 'stroke'),
                        'width'
                    )?.[1],
                    0
                ) === 0.254
        ).length
    ])

    // Both units draw a body of their own, and the symbol keeps them apart.
    assert.deepEqual(bodies, [
        ['U2_1_1', 1],
        ['U2_2_1', 1]
    ])
})
