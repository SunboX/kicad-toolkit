// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree as Tree
} from '../../src/extensions.mjs'

const SHEET_ID = '11111111-1111-4111-8111-111111111111'
const PLAIN = '(effects (font (size 1.27 1.27)))'
const HIDDEN = '(effects (font (size 1.27 1.27)) (hide yes))'

/**
 * Builds the drawing of a made-up library symbol with two units.
 * @returns {string}
 */
function librarySymbol() {
    const unit = (number) => `(symbol "PART_${number}_1"
        (rectangle (start -2 3) (end 4 -1) (stroke (width 0.2) (type default)) (fill (type none)))
        (pin input line (at -5 0 0) (length 3) (name "P" ${PLAIN}) (number "${number}" ${PLAIN})))`
    return `(symbol "Made:PART" (in_bom yes) (on_board yes)
        (property "Reference" "U" (at 0 5 0) ${PLAIN})
        (property "Value" "PART" (at 0 -5 0) ${PLAIN}) ${unit(1)} ${unit(2)})`
}

/**
 * Builds a placed symbol.
 * @param {{ pose?: string, unit?: number, x?: number, fields: string }} symbol Rotation and mirror, unit, place, and fields.
 * @returns {string}
 */
function placed({ pose = '0)', unit = 1, x = 100, fields }) {
    return `(symbol (lib_id "Made:PART") (at ${x} 100 ${pose} (unit ${unit})
        (in_bom yes) (on_board yes) (uuid "${unit}0000000-2222-4222-8222-222222222222")
        ${fields}
        (instances (project "made" (path "/${SHEET_ID}" (reference "U1") (unit ${unit})))))`
}

/**
 * Reads a made-up sheet.
 * @param {string[]} symbols Placed symbols.
 * @returns {object[]} Rows.
 */
function sheetRows(...symbols) {
    const source = `(kicad_sch (version 20250114) (generator "made")
        (uuid "${SHEET_ID}") (paper "A4") (lib_symbols ${librarySymbol()})
        ${symbols.join('\n')} (sheet_instances (path "/" (page "1"))))`
    return rowsOf('made.kicad_sch', source)
}

/**
 * Reads a made-up file.
 * @param {string} name File name.
 * @param {string} source Content.
 * @returns {object[]} Rows.
 */
function rowsOf(name, source) {
    return KicadParser.parseArrayBuffer(
        name,
        new TextEncoder().encode(source).buffer
    )
}

/**
 * Exports rows and reads one of the files.
 * @param {object[]} rows Rows.
 * @param {string} ending Ending of the file name.
 * @returns {Array} Root node.
 */
function exported(rows, ending) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows)
    const entry = entries.find(({ path }) => path.endsWith(ending))
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/**
 * Describes how a field of a symbol looks.
 * @param {Array} symbol Symbol node.
 * @param {string} name Name of the field.
 * @returns {{ at: number[], size: number[], sides: string[], hidden: boolean, color: number[], face: string }}
 */
function look(symbol, name) {
    const field = Tree.children(symbol, 'property').find(
        (node) => node[1] === name
    )
    const effects = Tree.child(field, 'effects')
    const font = Tree.child(effects, 'font')
    const numbers = (node) => (node || []).slice(1).map(Number)
    return {
        at: numbers(Tree.child(field, 'at')),
        size: numbers(Tree.child(font, 'size')),
        sides: (Tree.child(effects, 'justify') || []).slice(1),
        hidden: Boolean(Tree.child(effects, 'hide')),
        color: numbers(Tree.child(font, 'color')),
        face: Tree.textValue(Tree.child(font, 'face'))
    }
}

/**
 * Returns the only symbol of the exported library.
 * @param {object[]} rows Rows.
 * @returns {Array}
 */
function librarySymbolOf(rows) {
    return Tree.child(exported(rows, '.kicad_sym'), 'symbol')
}

test('hidden fields of a placed symbol keep place, font, and alignment', () => {
    const symbol = librarySymbolOf(
        sheetRows(
            placed({
                fields: `(property "Reference" "U1" (at 103 92 0) ${PLAIN})
                (property "Value" "Made" (at 97 110 90) (effects
                    (font (face "Arial") (size 2 1.5) (color 200 0 0 1))
                    (justify right top) (hide yes)))`
            })
        )
    )

    assert.deepEqual(look(symbol, 'Reference').at, [3, 8, 0])
    assert.deepEqual(look(symbol, 'Value'), {
        at: [-3, -10, 90],
        size: [2, 1.5],
        sides: ['right', 'top'],
        hidden: true,
        color: [200, 0, 0, 1],
        face: 'Arial'
    })
})

test('visible fields keep the width and the color of their letters', () => {
    const symbol = librarySymbolOf(
        sheetRows(
            placed({
                fields: `(property "Reference" "U1" (at 103 92 0)
                    (effects (font (size 2 1) (color 0 120 0 1))))
                (property "Value" "Made" (at 97 110 0) ${PLAIN})`
            })
        )
    )

    assert.deepEqual(look(symbol, 'Reference').size, [2, 1])
    assert.deepEqual(look(symbol, 'Reference').color, [0, 120, 0, 1])
    assert.deepEqual(look(symbol, 'Value').size, [1.27, 1.27])
    assert.deepEqual(look(symbol, 'Value').color, [])
})

test('hidden fields turn like the visible ones of a turned symbol', () => {
    for (const pose of ['90)', '180)', '270) (mirror x)', '0) (mirror y)']) {
        for (const angle of [0, 90]) {
            const field = (name, value, hide) =>
                `(property "${name}" "${value}" (at 96 107 ${angle}) (effects
                    (font (size 1.27 1.27)) (justify left bottom) ${hide}))`
            const symbol = librarySymbolOf(
                sheetRows(
                    placed({
                        pose,
                        fields:
                            field('Reference', 'U1', '') +
                            field('Value', 'Made', '(hide yes)')
                    })
                )
            )
            const shown = look(symbol, 'Reference')
            const hidden = look(symbol, 'Value')

            assert.deepEqual(hidden.at, shown.at, pose + angle)
            assert.deepEqual(hidden.sides, shown.sides, pose + angle)
            assert.deepEqual([shown.hidden, hidden.hidden], [false, true])
        }
    }
})

test('an italic field of a reversed symbol keeps the place of its letters', () => {
    const fields = `(property "Reference" "U1" (at 104 90 0)
            (effects (font (size 1.6 1.6) (italic yes)) (justify left)))
        (property "Value" "Made" (at 104 110 0) (effects
            (font (size 1.6 1.6) (italic yes)) (justify left) (hide yes)))`
    const at = (pose) => {
        const symbol = librarySymbolOf(sheetRows(placed({ pose, fields })))
        return ['Reference', 'Value'].map((name) => look(symbol, name).at)
    }

    assert.deepEqual(at('0)'), [
        [4, 10, 0],
        [4, -10, 0]
    ])
    // KiCad leaves an eighth of the height free behind the last letter.
    assert.deepEqual(at('180)'), [
        [3.8, 10, 0],
        [3.8, -10, 0]
    ])
})

test('a reference and a value with the same words keep their own places', () => {
    const symbol = librarySymbolOf(
        sheetRows(
            placed({
                fields: `(property "Value" "U1" (at 97 110 0) ${PLAIN})
                    (property "Reference" "U1" (at 103 92 0) ${PLAIN})`
            })
        )
    )

    assert.deepEqual(look(symbol, 'Reference').at, [3, 8, 0])
    assert.deepEqual(look(symbol, 'Value').at, [-3, -10, 0])
})

test('every unit keeps its own places of hidden fields', () => {
    const fields = (x, y, effects) =>
        `(property "Reference" "U1" (at ${x} 92 0) ${PLAIN})
        (property "Value" "Made" (at ${x} ${y} 0) ${effects})`
    const sheet = exported(
        sheetRows(
            placed({ unit: 1, fields: fields(100, 111, PLAIN) }),
            placed({ unit: 2, x: 150, fields: fields(150, 117, HIDDEN) })
        ),
        '.kicad_sch'
    )
    const places = Tree.children(sheet, 'symbol').map((symbol) => {
        const [, y] = Tree.child(symbol, 'at').slice(1).map(Number)
        const { at, hidden } = look(symbol, 'Value')
        return [Math.round((at[1] - y) * 1000) / 1000, hidden]
    })

    assert.deepEqual(places, [
        [11, false],
        [17, true]
    ])
})

test('fields of a library symbol keep place and font, hidden or not', () => {
    const symbol = librarySymbolOf(
        rowsOf(
            'made.kicad_sym',
            `(kicad_symbol_lib (version 20241209) (generator "made")
            (symbol "PART" (property "Reference" "U" (at 1.5 6 90) (effects
                (font (size 2 1) (color 0 120 0 1)) (justify left)))
            (property "Value" "PART" (at -2 -7 0) (effects
                (font (size 1.5 1.5)) (justify right top) (hide yes)))
            (symbol "PART_1_1" (rectangle (start -2 3) (end 4 -1)
                (stroke (width 0.2) (type default)) (fill (type none))))))`
        )
    )

    assert.deepEqual(look(symbol, 'Reference'), {
        at: [1.5, 6, 90],
        size: [2, 1],
        sides: ['left'],
        hidden: false,
        color: [0, 120, 0, 1],
        face: ''
    })
    assert.deepEqual(look(symbol, 'Value'), {
        at: [-2, -7, 0],
        size: [1.5, 1.5],
        sides: ['right', 'top'],
        hidden: true,
        color: [],
        face: ''
    })
})

test('rows name the field that a text shows', () => {
    const rows = sheetRows(
        placed({
            fields: `(property "Reference" "U1" (at 103 92 0) ${PLAIN})
                (property "Value" "Made" (at 97 110 0) ${HIDDEN})`
        })
    )
    const texts = rows.filter(({ type }) => type === 'schematic_text')
    const { metadata } = rows.find(({ type }) => type === 'schematic_component')

    assert.deepEqual(
        texts.map(({ source_text_kind: kind, text }) => [kind, text]),
        [['Reference', 'U1']]
    )
    assert.deepEqual(metadata.kicad_symbol.properties, {
        Reference: { value: 'U1' },
        Value: {
            value: 'Made',
            at: { x: -3, y: -10, rotation: 0 },
            effects: { hide: true }
        }
    })
})
