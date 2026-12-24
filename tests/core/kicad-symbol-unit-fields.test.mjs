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
 * Builds a made-up library symbol with two units.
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
 * Builds a placed unit of the part U1.
 * @param {number} unit Number of the unit.
 * @param {Record<string, string>} fields Values of the fields. A leading `-` hides a field.
 * @param {string} [flags] Settings of the unit.
 * @returns {string}
 */
function placed(unit, fields, flags = '(in_bom yes) (on_board yes)') {
    const x = 50 + unit * 50
    const properties = Object.entries({
        Reference: 'U1',
        Value: 'Made',
        ...fields
    }).map(([name, value], index) => {
        const effects = value.startsWith('-') ? HIDDEN : PLAIN
        const content = value.replace(/^-/u, '')
        return `(property "${name}" "${content}" (at ${x} ${110 + index * 3} 0) ${effects})`
    })
    return `(symbol (lib_id "Made:PART") (at ${x} 100 0) (unit ${unit}) ${flags}
        (uuid "${unit}0000000-2222-4222-8222-222222222222")
        ${properties.join('\n')}
        (instances (project "made" (path "/${SHEET_ID}" (reference "U1") (unit ${unit})))))`
}

/**
 * Reads a made-up sheet whose symbols have two units.
 * @param {string[]} symbols Placed units.
 * @returns {object[]} Rows.
 */
function sheetRows(...symbols) {
    return sheetRowsWith(librarySymbol(), ...symbols)
}

/**
 * Reads a made-up sheet.
 * @param {string} library Library symbol.
 * @param {string[]} symbols Placed units.
 * @returns {object[]} Rows.
 */
function sheetRowsWith(library, ...symbols) {
    const source = `(kicad_sch (version 20250114) (generator "made")
        (uuid "${SHEET_ID}") (paper "A4") (lib_symbols ${library})
        ${symbols.join('\n')} (sheet_instances (path "/" (page "1"))))`
    return KicadParser.parseArrayBuffer(
        'made.kicad_sch',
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
 * Lists the fields of a symbol. A leading `-` marks a hidden one.
 * @param {Array} symbol Symbol node.
 * @returns {Record<string, string>} Values by name.
 */
function fieldsOf(symbol) {
    return Object.fromEntries(
        Tree.children(symbol, 'property').map((node) => [
            node[1],
            (Tree.child(Tree.child(node, 'effects'), 'hide') ? '-' : '') +
                node[2]
        ])
    )
}

/**
 * Exports rows and lists the placed units.
 * @param {object[]} rows Rows.
 * @returns {{ unit: number, fields: Record<string, string>, node: Array }[]}
 */
function units(rows) {
    return Tree.children(exported(rows, '.kicad_sch'), 'symbol').map(
        (node) => ({
            unit: Number(Tree.child(node, 'unit')[1]),
            fields: fieldsOf(node),
            node
        })
    )
}

test('every unit keeps the values of its own fields', () => {
    const list = units(
        sheetRows(
            placed(1, { Tolerance: '13 %', Hint: '-first' }),
            placed(2, { Tolerance: '14 %', Hint: '-second' })
        )
    )

    assert.deepEqual(
        list.map(({ unit, fields }) => [unit, fields.Tolerance, fields.Hint]),
        [
            [1, '13 %', '-first'],
            [2, '14 %', '-second']
        ]
    )
})

test('a field stays with the unit that has it', () => {
    const [first, second] = units(
        sheetRows(
            placed(1, { Left: 'one' }),
            placed(2, { Right: 'two', Secret: '-three' })
        )
    )

    assert.equal(first.fields.Left, 'one')
    assert.equal('Right' in first.fields, false)
    assert.equal(second.fields.Right, 'two')
    assert.equal(second.fields.Secret, '-three')
    assert.equal('Left' in second.fields, false)
})

test('every unit keeps its own value and footprint', () => {
    const rows = sheetRows(
        placed(1, { Value: 'One', Footprint: '-Made:A' }),
        placed(2, { Value: 'Two', Footprint: '-Made:B' })
    )

    assert.deepEqual(
        units(rows).map(({ fields }) => [fields.Value, fields.Footprint]),
        [
            ['One', '-Made:A'],
            ['Two', '-Made:B']
        ]
    )
    const instances = Tree.child(
        exported(rows, '.kicad_sch'),
        'symbol_instances'
    )
    assert.deepEqual(
        Tree.children(instances, 'path').map((path) => [
            Tree.child(path, 'value')[1],
            Tree.child(path, 'footprint')[1]
        ]),
        [
            ['One', 'Made:A'],
            ['Two', 'Made:B']
        ]
    )
})

test('every unit keeps its own settings', () => {
    const list = units(
        sheetRows(
            placed(1, {}, '(in_bom yes) (on_board yes) (dnp no)'),
            placed(2, {}, '(in_bom no) (on_board yes) (dnp yes)')
        )
    )

    assert.deepEqual(
        list.map(({ node }) =>
            ['in_bom', 'on_board', 'dnp'].map(
                (name) => Tree.child(node, name)[1]
            )
        ),
        [
            ['yes', 'yes', 'no'],
            ['no', 'yes', 'yes']
        ]
    )
})

test('the library symbol has the fields of the first unit', () => {
    const rows = sheetRows(
        placed(2, { Value: 'Two', Tolerance: '14 %' }),
        placed(1, { Value: 'One', Tolerance: '13 %' })
    )
    const symbol = Tree.child(exported(rows, '.kicad_sym'), 'symbol')

    assert.equal(fieldsOf(symbol).Value, 'One')
    assert.equal(fieldsOf(symbol).Tolerance.replace(/^-/u, ''), '13 %')
})

test('a unit that states no fields has those of its part', () => {
    const rows = sheetRows(
        placed(1, { Value: 'One', Tolerance: '13 %' }),
        placed(2, { Value: 'One', Tolerance: '14 %' })
    )
    const components = rows.filter(({ type }) => type === 'schematic_component')
    delete components[1].metadata
    const [, second] = units(rows)

    assert.equal(second.fields.Value, 'One')
    assert.equal(second.fields.Tolerance.replace(/^-/u, ''), '13 %')
})

test('units keep their numbers in any order of the file', () => {
    const list = units(
        sheetRows(placed(2, { Own: 'second' }), placed(1, { Own: 'first' }))
    )

    assert.deepEqual(
        list
            .map(({ unit, fields }) => [unit, fields.Own])
            .toSorted(([left], [right]) => left - right),
        [
            [1, 'first'],
            [2, 'second']
        ]
    )
})

test('a unit without the ones before it keeps its number and its pins', () => {
    const rows = sheetRows(placed(2, {}))
    const [{ node, unit }] = units(rows)
    const path = Tree.child(
        Tree.child(Tree.child(node, 'instances'), 'project'),
        'path'
    )
    const symbol = Tree.child(exported(rows, '.kicad_sym'), 'symbol')
    const pins = Tree.children(symbol, 'symbol').map((body) => [
        body[1].replace(/^.*?_(\d+)_1$/u, '$1'),
        Tree.children(body, 'pin').map((pin) => Tree.child(pin, 'number')[1])
    ])

    assert.equal(unit, 2)
    assert.equal(Number(Tree.child(path, 'unit')[1]), 2)
    assert.deepEqual(pins, [
        ['1', []],
        ['2', ['2']]
    ])
})

test('rows state the number of a unit only for symbols with several', () => {
    const numbers = (rows) =>
        rows
            .filter(({ type }) => type === 'schematic_component')
            .map(({ metadata }) => metadata.kicad_symbol.unit)
    const single = librarySymbol().replace(/\(symbol "PART_2_1"[^]*$/u, ')')

    assert.deepEqual(numbers(sheetRows(placed(2, {}), placed(1, {}))), [2, 1])
    assert.deepEqual(numbers(sheetRowsWith(single, placed(1, {}))), [undefined])
})

test('another symbol with the same reference is no unit of the part', () => {
    const other = librarySymbol()
        .replaceAll('PART', 'OTHER')
        .replace(/\(symbol "OTHER_2_1"[^]*$/u, ')')
        .replace('(number "1"', '(number "9"')
    const alone = placed(3, { Own: 'other' })
        .replace('Made:PART', 'Made:OTHER')
        .replaceAll('(unit 3)', '(unit 1)')
    const rows = sheetRowsWith(
        librarySymbol() + other,
        placed(2, { Own: 'second' }),
        alone,
        placed(1, { Own: 'first' })
    )
    const bodies = new Map(
        Tree.children(
            Tree.child(exported(rows, '.kicad_sch'), 'lib_symbols'),
            'symbol'
        ).map((symbol) => [symbol[1], Tree.children(symbol, 'symbol').length])
    )
    const list = units(rows).map(({ unit, fields, node }) => [
        fields.Own,
        unit,
        bodies.get(Tree.child(node, 'lib_id')[1].split(':').at(-1))
    ])

    // Several bodies would put a letter behind the reference.
    assert.deepEqual(
        list
            .map(([own, unit, count]) => [own, unit, count > 1])
            .toSorted(([left], [right]) => left.localeCompare(right)),
        [
            ['first', 1, true],
            ['other', 1, false],
            ['second', 2, true]
        ]
    )
})

test('a unit placed twice is there twice with the same number', () => {
    const again = placed(2, { Own: 'again' })
        .replace('20000000-', '30000000-')
        .replaceAll('(at 150 ', '(at 200 ')
    const list = units(
        sheetRows(placed(2, { Own: 'second' }), again, placed(1, {}))
    )

    assert.deepEqual(list.map(({ unit }) => unit).toSorted(), [1, 2, 2])
})
