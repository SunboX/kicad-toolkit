// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../../src/parser.mjs'
import {
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'

const ROOT = '00000000-0000-4000-8000-000000000001'
const FILLED = '(fill (type background))'
const UNFILLED = '(fill (type none))'
let ids = 1

/**
 * Returns the next unique id of the made-up sheets.
 * @returns {string}
 */
function uuid() {
    ids += 1
    return `(uuid "00000000-0000-4000-8000-${String(ids).padStart(12, '0')}")`
}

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
 * @param {string} [color] Color channels.
 * @returns {string}
 */
function stroke(width = 0.254, type = 'default', color = '') {
    return `(stroke (width ${width}) (type ${type})
        ${color && `(color ${color})`})`
}

/**
 * Writes a pin.
 * @param {string} name Name of the pin.
 * @param {string} number Number of the pin.
 * @param {string} at Connection point and angle.
 * @param {{ length?: number, type?: string, extra?: string }} [options] Further settings.
 * @returns {string}
 */
function pin(name, number, at, options = {}) {
    const { length = 2.54, type = 'passive', extra = '' } = options
    return `(pin ${type} line (at ${at}) (length ${length}) ${extra}
        (name "${name}" ${effects()}) (number "${number}" ${effects()}))`
}

/**
 * Writes a library symbol.
 * @param {string} name Name of the symbol.
 * @param {string} units Sub-symbols.
 * @param {string} [settings] Settings of the symbol.
 * @returns {string}
 */
function librarySymbol(name, units, settings = '(pin_names (offset 0.508))') {
    return `(symbol "Made:${name}" ${settings}
        (in_bom yes) (on_board yes)
        (property "Reference" "U" (at 0 9 0) ${effects()})
        (property "Value" "${name}" (at 0 -9 0) ${effects()})
        ${units})`
}

const TURN = librarySymbol(
    'TURN',
    `(symbol "TURN_0_1"
        (rectangle (start -5.08 5.08) (end 5.08 -3.81) ${stroke()} ${FILLED})
        (polyline (pts (xy -3.81 3.81) (xy -1.27 3.81) (xy -3.81 1.27)
            (xy -3.81 3.81)) ${stroke()} (fill (type outline)))
        (polyline (pts (xy -2.54 -2.54) (xy 0 -1.27) (xy 1.27 -2.54))
            ${stroke(0.1524, 'dash')} ${UNFILLED})
        (circle (center 2.54 2.54) (radius 1.27) ${stroke(0)}
            (fill (type color) (color 40 160 60 1)))
        (arc (start 1.27 0) (mid 2.54 1.27) (end 3.81 0) ${stroke()} ${UNFILLED})
        (text "TX" (at -1.27 -3 900) ${effects('left bottom')}))
    (symbol "TURN_1_1"
        ${pin('IN', '1', '-7.62 2.54 0')}
        ${pin('OUT', '2', '8.89 0 180', { length: 3.81 })}
        ${pin('TOP', 'A3', '1.27 6.35 270', { length: 1.27 })}
        ${pin('GND', '4', '-1.27 -8.89 90', { length: 5.08 })}
        ${pin('~', '5', '-7.62 -2.54 0')})`
)
const DUAL = librarySymbol(
    'DUAL',
    `(symbol "DUAL_0_1" (circle (center 0 0) (radius 0.635)
        ${stroke()} ${UNFILLED}))
    (symbol "DUAL_1_1"
        (rectangle (start -3.81 2.54) (end 3.81 -2.54) ${stroke()} ${FILLED})
        ${pin('A', '1', '-6.35 0 0')} ${pin('Y', '2', '6.35 0 180')})
    (symbol "DUAL_2_1"
        (polyline (pts (xy -3.81 2.54) (xy 3.81 0) (xy -3.81 -2.54)
            (xy -3.81 2.54)) ${stroke()} ${FILLED})
        ${pin('A', '3', '-6.35 0 0')} ${pin('Y', '4', '6.35 0 180')})`
)
const PLAIN = librarySymbol(
    'PLAIN',
    `(symbol "PLAIN_0_1" (rectangle (start -2.54 3.81) (end 2.54 -3.81)
        ${stroke()} ${FILLED}))
    (symbol "PLAIN_1_1" ${pin('NC', '', '-5.08 2.54 0')}
        ${pin('NC', '', '-5.08 0 0')} ${pin('~', '', '-5.08 -2.54 0')}
        ${pin('B', '', '5.08 0 180')})`,
    '(pin_numbers (hide yes)) (pin_names (offset 1.016) (hide yes))'
)
const STACK = librarySymbol(
    'STACK',
    `(symbol "STACK_0_1" (rectangle (start -2.54 2.54) (end 2.54 -2.54)
        ${stroke()} ${FILLED}))
    (symbol "STACK_1_1" ${pin('S', '1', '-5.08 0 0')}
        ${pin('S', '2', '-5.08 0 0', { extra: '(hide yes)' })}
        ${pin('S', '3', '-5.08 0 0', { extra: '(hide yes)' })}
        ${pin('D', '4', '5.08 0 180')})`
)
const MIXED = librarySymbol(
    'MIXED',
    `(symbol "MIXED_1_1"
        (rectangle (start -2.54 3.81) (end 2.54 -3.81) ${stroke()} ${FILLED})
        ${pin('A', '1', '-5.08 2.54 0')} ${pin('NC', '', '-5.08 0 0')}
        ${pin('B', '2', '-5.08 -2.54 0')} ${pin('4', '', '5.08 0 180')})`
)
const BARE = librarySymbol(
    'BARE',
    `(symbol "BARE_1_1" ${pin('A', '1', '-5.08 0 0')}
        ${pin('B', '2', '5.08 0 180')})`
)
const WORDS = librarySymbol(
    'WORDS',
    `(symbol "WORDS_0_1" (text "no parts here" (at 0 0 0) ${effects()}))`
)
const GROUND = `(symbol "Made:GND" (power) (pin_names (offset 0))
    (in_bom yes) (on_board yes)
    (property "Reference" "#PWR" (at 0 -6.35 0) ${effects('', '(hide yes)')})
    (property "Value" "GND" (at 0 -3.81 0) ${effects()})
    (symbol "GND_0_1" (polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -1.27)
        (xy 0 -2.54) (xy -1.27 -1.27) (xy 0 -1.27)) ${stroke(0.2)} ${UNFILLED}))
    (symbol "GND_1_1" ${pin('GND', '1', '0 0 270', { length: 0, type: 'power_in', extra: '(hide yes)' })}))`

/**
 * Places a symbol.
 * @param {string} name Name of the library symbol.
 * @param {string} reference Reference.
 * @param {number[]} at Place and angle.
 * @param {{ mirror?: string, unit?: number, settings?: string, value?: string, referenceEffects?: string, fields?: string }} [options] Further settings.
 * @returns {string}
 */
function placed(name, reference, [x, y, angle = 0], options = {}) {
    const { mirror = '', unit = 1, value = name, fields = '' } = options
    const { settings = '(in_bom yes) (on_board yes) (dnp no)' } = options
    return `(symbol (lib_id "Made:${name}") (at ${x} ${y} ${angle})
        ${mirror && `(mirror ${mirror})`} (unit ${unit}) ${settings} ${uuid()}
        (property "Reference" "${reference}" (at ${x} ${y - 11} 0)
            ${options.referenceEffects ?? effects()})
        (property "Value" "${value}" (at ${x} ${y + 11} 0) ${effects()})
        (property "Footprint" "Made:LAND" (at ${x} ${y} 0)
            ${effects('', '(hide yes)')})
        ${fields}
        (instances (project "made" (path "/${ROOT}"
            (reference "${reference}") (unit ${unit})))))`
}

/**
 * Places a power symbol.
 * @param {number} x Horizontal place.
 * @param {number} y Vertical place.
 * @param {number} [angle] Rotation of the symbol.
 * @param {string} [value] Name of the net.
 * @returns {string}
 */
function ground(x, y, angle = 0, value = 'GND') {
    return `(symbol (lib_id "Made:GND") (at ${x} ${y} ${angle}) (unit 1)
        (in_bom yes) (on_board yes) (dnp no) ${uuid()}
        (property "Reference" "#PWR${ids}" (at ${x} ${y} 0)
            ${effects('', '(hide yes)')})
        (property "Value" "${value}" (at ${x + 1} ${y + 4} 0) ${effects()})
        (instances (project "made" (path "/${ROOT}"
            (reference "#PWR${ids}") (unit 1)))))`
}

/**
 * Writes a chain of wires.
 * @param {...number[]} points Points of the chain.
 * @returns {string}
 */
function wire(...points) {
    return points
        .slice(1)
        .map(
            (point, index) => `(wire (pts (xy ${points[index].join(' ')})
                (xy ${point.join(' ')})) ${stroke(0)} ${uuid()})`
        )
        .join('\n')
}

/**
 * Writes a label.
 * @param {string} type Node name of the label.
 * @param {string} text Text.
 * @param {number[]} at Place and angle.
 * @param {string} justify Alignment.
 * @param {string} [shape] Shape.
 * @returns {string}
 */
function label(type, text, at, justify, shape = 'input') {
    return `(${type} "${text}" ${type === 'label' ? '' : `(shape ${shape})`}
        (at ${at.join(' ')}) ${effects(justify)} ${uuid()})`
}

/**
 * Converts the content of a made-up sheet to rows.
 * @param {string[]} items Items of the sheet.
 * @returns {object[]}
 */
function rowsOf(items) {
    return parsed(`(kicad_sch (version 20250114) (generator "made")
        (uuid "${ROOT}") (paper "A3")
        (lib_symbols ${[TURN, DUAL, PLAIN, MIXED, STACK, BARE, WORDS, GROUND].join('\n')})
        ${items.join('\n')}
        (sheet_instances (path "/" (page "1"))))`)
}

/**
 * Reads a KiCad sheet.
 * @param {string} data Content of the sheet.
 * @returns {object[]}
 */
function parsed(data) {
    return Parser.parse({ fileName: 'made.kicad_sch', data }).model
}

/**
 * Exports rows as a KiCad sheet.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string}
 */
function exported(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_sch'))
    return new TextDecoder().decode(entry.bytes)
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
            // The export names its library symbols after the parts.
            .filter(
                ([key]) =>
                    !['library_reference', 'libraryReference'].includes(key)
            )
            .sort(([first], [second]) => (first < second ? -1 : 1))
            .map(([key, entry]) => [key, withoutIds(entry)])
    )
}

/**
 * Describes all rows but the diagnostics of the reader.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function described(rows) {
    return rows
        .filter(({ type }) => type !== 'source_project_metadata')
        .map((row) => JSON.stringify(withoutIds(row)))
        .sort()
}

/**
 * Lists the entries of a list that another one does not have.
 * @param {string[]} list Entries.
 * @param {string[]} others Entries to compare with.
 * @returns {string[]}
 */
function missingIn(list, others) {
    const left = [...others]
    return list.filter((entry) => {
        const index = left.indexOf(entry)
        if (index >= 0) left.splice(index, 1)
        return index < 0
    })
}

/**
 * Lists the pins of every net by their part, number, and name. Nets without a
 * name of their own are numbered by the reader, which depends on their order.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function netsOf(rows) {
    const byId = new Map()
    for (const row of rows) {
        if (row.type === 'source_component') {
            byId.set(row.source_component_id, row)
        }
        if (row.type === 'source_port') byId.set(row.source_port_id, row)
        if (row.type === 'source_net') byId.set(row.source_net_id, row)
    }
    return rows
        .filter((row) => row.type === 'source_trace')
        .map((trace) => {
            const pins = trace.connected_source_port_ids.map((id) => {
                const port = byId.get(id)
                const part = byId.get(port.source_component_id)
                const number = port.pin_number ?? port.port_hints?.[0] ?? ''
                return `${part.name}.${number || port.name}`
            })
            const names = trace.connected_source_net_ids
                .map((id) => byId.get(id).name)
                .filter((name) => !/^UnknownNet\d+$/u.test(name))
            return `${names.join('+')}: ${pins.sort().join(' ')}`
        })
        .sort()
}

/**
 * Checks that every row of a sheet is the same after the way back.
 * @param {string[]} items Items of the sheet.
 * @returns {{ rows: object[], back: object[], tree: Array }}
 */
function checkWayBack(items) {
    const rows = rowsOf(items)
    const text = exported(rows)
    const back = parsed(text)
    const [before, after] = [described(rows), described(back)]
    assert.deepEqual(
        { lost: missingIn(before, after), added: missingIn(after, before) },
        { lost: [], added: [] }
    )
    assert.deepEqual(netsOf(back), netsOf(rows))
    return { rows, back, tree: SExpressionParser.parse(text) }
}

test('Turned and mirrored symbols come back with wires at their pins', () => {
    const { rows } = checkWayBack([
        placed('TURN', 'U1', [50.8, 50.8]),
        placed('TURN', 'U2', [101.6, 50.8, 90]),
        placed('TURN', 'U3', [152.4, 50.8, 180]),
        placed('TURN', 'U4', [203.2, 50.8, 270]),
        placed('TURN', 'U5', [50.8, 101.6], { mirror: 'x' }),
        placed('TURN', 'U6', [101.6, 101.6], { mirror: 'y' }),
        placed('TURN', 'U7', [152.4, 101.6, 90], { mirror: 'x' }),
        placed('TURN', 'U8', [203.2, 101.6, 90], { mirror: 'y' }),
        wire([59.69, 50.8], [71.12, 50.8], [71.12, 58.42], [99.06, 58.42]),
        wire([43.18, 48.26], [43.18, 53.34])
    ])
    assert.deepEqual(netsOf(rows), [': U1.1 U1.5', ': U1.2 U2.1'])
})

test('The units of a part and pins without a number come back', () => {
    checkWayBack([
        placed('DUAL', 'U1', [50.8, 50.8]),
        placed('DUAL', 'U1', [101.6, 50.8, 180], { unit: 2 }),
        placed('PLAIN', 'U2', [152.4, 50.8], { value: 'none' }),
        wire([57.15, 50.8], [95.25, 50.8]),
        wire([147.32, 48.26], [139.7, 48.26], [139.7, 53.34], [147.32, 53.34])
    ])
})

test('Units stay one part when letters follow its number', () => {
    const { tree } = checkWayBack([
        placed('DUAL', 'U1X', [50.8, 50.8]),
        placed('DUAL', 'U1X', [101.6, 50.8], { unit: 2 }),
        wire([57.15, 50.8], [95.25, 50.8])
    ])
    const symbols = SExpressionTree.children(
        SExpressionTree.child(tree, 'lib_symbols'),
        'symbol'
    )
    assert.equal(symbols.length, 1)
    assert.deepEqual(
        SExpressionTree.children(tree, 'symbol').map((node) =>
            SExpressionTree.child(node, 'unit')
        ),
        [
            ['unit', 1],
            ['unit', 2]
        ]
    )
})

test('Symbols that repeat a reference with its pins are no units', () => {
    const { tree } = checkWayBack([
        placed('STACK', 'U1', [50.8, 50.8]),
        placed('STACK', 'U1', [101.6, 50.8]),
        placed('DUAL', 'U2', [152.4, 50.8]),
        placed('DUAL', 'U2', [203.2, 50.8], { unit: 2 }),
        placed('DUAL', 'U2', [254, 50.8]),
        placed('PLAIN', 'U3', [50.8, 101.6]),
        wire([55.88, 50.8], [96.52, 50.8])
    ])
    const { children, child } = SExpressionTree
    const library = new Map(
        children(child(tree, 'lib_symbols'), 'symbol').map((symbol) => [
            symbol[1],
            children(symbol, 'symbol').length || 1
        ])
    )
    const units = children(tree, 'symbol').map((node) => {
        const reference = children(node, 'property').find(
            (property) => property[1] === 'Reference'
        )
        const name = child(node, 'lib_id')[1].split(':').at(-1)
        return [reference[2], child(node, 'unit')[1], library.get(name)]
    })
    // KiCad puts letters behind the reference of a symbol with several units.
    assert.deepEqual(units, [
        ['U1', 1, 1],
        ['U1', 1, 1],
        ['U2', 1, 2],
        ['U2', 2, 2],
        ['U2', 1, 2],
        ['U3', 1, 1]
    ])
})

test('Symbols without a body do not get one', () => {
    checkWayBack([
        placed('BARE', 'U1', [50.8, 50.8]),
        placed('WORDS', 'LOGO1', [101.6, 50.8]),
        placed('WORDS', 'LOGO?', [152.4, 50.8]),
        wire([55.88, 50.8], [66.04, 50.8])
    ])
    checkWayBack([placed('WORDS', 'LOGO1', [50.8, 50.8])])
})

test('Pins without a number stay apart from numbered ones', () => {
    const { rows, back, tree } = checkWayBack([
        placed('MIXED', 'U1', [50.8, 50.8]),
        placed('DUAL', 'U2', [101.6, 50.8]),
        placed('DUAL', 'U3', [101.6, 76.2]),
        wire([45.72, 50.8], [38.1, 50.8], [38.1, 76.2], [95.25, 76.2]),
        wire([55.88, 50.8], [95.25, 50.8])
    ])
    assert.deepEqual(netsOf(rows), [': U1.4 U2.1', ': U1.NC U3.1'])
    for (const list of [rows, back]) {
        assert.deepEqual(
            list
                .filter(
                    (row) =>
                        row.type === 'source_port' &&
                        ['A', 'B', 'NC', '4'].includes(row.name) &&
                        row.source_component_id.endsWith('_u1')
                )
                .map((row) => [row.name, row.pin_number])
                .sort(),
            [
                ['4', undefined],
                ['A', 1],
                ['B', 2],
                ['NC', undefined]
            ]
        )
    }
    const library = SExpressionTree.child(tree, 'lib_symbols')
    assert.equal(
        SExpressionTree.children(library, 'symbol')
            .flatMap((node) => [
                node,
                ...SExpressionTree.children(node, 'symbol')
            ])
            .flatMap((node) => SExpressionTree.children(node, 'pin'))
            .filter((node) => SExpressionTree.child(node, 'number')[1] === '')
            .length,
        2
    )
})

test('Settings and fields of placed symbols come back', () => {
    checkWayBack([
        placed('DUAL', 'U1', [50.8, 50.8], {
            settings:
                '(exclude_from_sim yes) (in_bom no) (on_board no) (dnp yes)',
            referenceEffects: effects('left bottom', '(hide yes)'),
            fields: `(property "Tolerance" "1 %" (at 60 45 90)
                    ${effects('right top')})
                (property "Datasheet" "https://example.test/a.pdf" (at 0 0 0)
                    ${effects('', '(hide yes)')})
                (property "Order" "A-1" (at 50 60 0)
                    ${effects('', '(hide yes)')})`
        }),
        placed('PLAIN', 'U2', [101.6, 50.8], { mirror: 'y' })
    ])
})

test('Hidden pins at the place of another pin stay connected', () => {
    const { rows } = checkWayBack([
        placed('STACK', 'Q1', [50.8, 50.8]),
        placed('STACK', 'Q2', [101.6, 50.8, 90]),
        wire([45.72, 50.8], [38.1, 50.8]),
        wire([55.88, 50.8], [76.2, 50.8], [76.2, 55.88], [101.6, 55.88])
    ])
    assert.deepEqual(netsOf(rows), [
        ': Q1.1 Q1.2 Q1.3',
        ': Q1.4 Q2.1 Q2.2 Q2.3'
    ])
})

test('References come back as they are', () => {
    checkWayBack([
        placed('DUAL', 'R?', [50.8, 50.8], { value: 'one' }),
        placed('DUAL', 'R?', [101.6, 50.8], { value: 'two' }),
        placed('STACK', 'U$1', [152.4, 50.8]),
        placed('STACK', 'TP-1', [203.2, 50.8]),
        placed('STACK', 'AA-999', [254, 50.8])
    ])
})

test('Power symbols come back as symbols with their drawing', () => {
    const { rows, tree } = checkWayBack([
        placed('DUAL', 'U1', [50.8, 50.8]),
        wire([44.45, 50.8], [40.64, 50.8], [40.64, 53.34]),
        ground(40.64, 53.34),
        ground(57.15, 50.8, 90),
        ground(101.6, 50.8, 180, 'AGND'),
        placed('DUAL', 'U2', [107.95, 50.8])
    ])
    assert.deepEqual(netsOf(rows), ['AGND: U2.1', 'GND: U1.1 U1.2'])

    // The drawing belongs to the symbols, the sheet itself has none.
    assert.deepEqual(SExpressionTree.children(tree, 'polyline'), [])
    const library = SExpressionTree.child(tree, 'lib_symbols')
    const power = SExpressionTree.children(library, 'symbol').filter((node) =>
        SExpressionTree.hasChild(node, 'power')
    )
    assert.deepEqual(
        power.map((node) => SExpressionTree.children(node, 'polyline').length),
        [5, 5, 5]
    )
})

test('Labels of every kind come back in every direction', () => {
    const shapes = ['input', 'output', 'bidirectional', 'tri_state', 'passive']
    const looks = [
        [0, 'left'],
        [90, 'left'],
        [180, 'right'],
        [270, 'right']
    ]
    const labels = ['label', 'global_label', 'hierarchical_label'].flatMap(
        (type, row) =>
            looks.map(([angle, justify], column) => {
                const at = [40.64 + column * 25.4, 40.64 + row * 25.4]
                return [
                    wire(at, [at[0] + 5.08, at[1] + 5.08]),
                    label(
                        type,
                        `N${row}${column}`,
                        [...at, angle],
                        type === 'label' ? justify + ' bottom' : justify,
                        shapes[(row + column) % shapes.length]
                    )
                ].join('\n')
            })
    )
    checkWayBack(labels)
})

test('Nets whose names differ only in their case stay apart', () => {
    const { rows } = checkWayBack([
        placed('DUAL', 'U1', [50.8, 50.8]),
        placed('DUAL', 'U2', [101.6, 50.8]),
        label('global_label', 'Sense', [44.45, 50.8, 180], 'right'),
        label('global_label', 'SENSE', [57.15, 50.8, 0], 'left'),
        label('global_label', 'SENSE', [95.25, 50.8, 180], 'right'),
        label('global_label', 'Sense', [107.95, 50.8, 0], 'left')
    ])
    assert.deepEqual(netsOf(rows), ['SENSE: U1.2 U2.1', 'Sense: U1.1 U2.2'])
})

test('Crosses of open pins come back', () => {
    const { tree } = checkWayBack([
        placed('DUAL', 'U1', [50.8, 50.8]),
        placed('STACK', 'Q1', [101.6, 50.8]),
        `(no_connect (at 57.15 50.8) ${uuid()})`,
        `(no_connect (at 96.52 50.8) ${uuid()})`
    ])
    assert.deepEqual(
        SExpressionTree.children(tree, 'no_connect')
            .map((node) =>
                SExpressionTree.vec2(SExpressionTree.child(node, 'at'))
            )
            .sort((first, second) => first.x - second.x),
        [
            { x: 57.15, y: 50.8 },
            { x: 96.52, y: 50.8 }
        ]
    )
})

test('Wires connect where they did before', () => {
    const { rows } = checkWayBack([
        placed('DUAL', 'U1', [50.8, 50.8]),
        placed('DUAL', 'U2', [101.6, 50.8]),
        placed('DUAL', 'U3', [101.6, 76.2]),
        wire([57.15, 50.8], [76.2, 50.8], [95.25, 50.8]),
        wire([76.2, 50.8], [76.2, 76.2], [95.25, 76.2]),
        // This one only crosses the wire between the parts.
        wire([83.82, 40.64], [83.82, 60.96]),
        label('label', 'CROSS', [83.82, 40.64, 90], 'left bottom'),
        `(junction (at 76.2 50.8) (diameter 0) (color 0 0 0 0) ${uuid()})`
    ])
    assert.deepEqual(netsOf(rows), [': U1.2 U2.1 U3.1', 'CROSS: '])
})

test('Drawings and texts of the page come back', () => {
    checkWayBack([
        `(rectangle (start 25.4 25.4) (end 76.2 50.8) ${stroke(0.5, 'dash')}
            (fill (type color) (color 250 230 180 1)) ${uuid()})`,
        `(rectangle (start 101.6 25.4) (end 127 50.8)
            ${stroke(0.3, 'default', '10 20 30 1')} ${UNFILLED} ${uuid()})`,
        `(polyline (pts (xy 25.4 60.96) (xy 76.2 60.96) (xy 76.2 66.04))
            ${stroke(0.3, 'dash')} ${uuid()})`,
        `(circle (center 101.6 76.2) (radius 7.62)
            ${stroke(0, 'default', '200 0 0 1')} ${UNFILLED} ${uuid()})`,
        `(arc (start 120.65 76.2) (mid 127 69.85) (end 133.35 76.2)
            ${stroke()} ${UNFILLED} ${uuid()})`,
        `(text "Left" (at 30.48 35.56 0) ${effects('left bottom')} ${uuid()})`,
        `(text "Turned" (at 81.28 60.96 90) ${effects('right top')} ${uuid()})`,
        `(text "Large" (at 110 90 0) (effects (font (size 2.54 2.54)
            (color 0 90 160 1))) ${uuid()})`
    ])
})

test('Outlines of areas come back open or closed as they were', () => {
    const { rows, tree } = checkWayBack([
        `(polyline (pts (xy 25.4 25.4) (xy 50.8 25.4) (xy 50.8 38.1))
            ${stroke()} ${FILLED} ${uuid()})`,
        `(polyline (pts (xy 76.2 25.4) (xy 101.6 25.4) (xy 101.6 38.1)
            (xy 76.2 25.4)) ${stroke()} ${FILLED} ${uuid()})`
    ])
    const lengths = (node) =>
        SExpressionTree.children(node, 'polyline').map(
            (line) =>
                SExpressionTree.children(
                    SExpressionTree.child(line, 'pts'),
                    'xy'
                ).length
        )
    assert.deepEqual(lengths(tree), [3, 4])

    // Other software leaves out the way back to the first point.
    const foreign = rows.map((row) =>
        row.type === 'source_project_metadata'
            ? { ...row, software_used_string: 'Altium Designer' }
            : row
    )
    assert.deepEqual(
        lengths(SExpressionParser.parse(exported(foreign))),
        [4, 4]
    )
})
