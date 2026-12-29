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

/**
 * Builds a made-up library symbol. Its units differ in their pins.
 * @param {string} name Name of the symbol.
 * @param {number} width Width of the drawing.
 * @param {string[][]} units Pin numbers of every unit.
 * @returns {string}
 */
function librarySymbol(name, width, units) {
    const bodies = units.map((pins, index) => {
        const drawn = pins.map(
            (pin, row) =>
                `(pin input line (at -5.08 ${-2.54 * row} 0) (length 2.54) (name "P${pin}" ${PLAIN}) (number "${pin}" ${PLAIN}))`
        )
        return `(symbol "${name}_${index + 1}_1"
            (rectangle (start -2.54 3) (end ${width} -4) (stroke (width 0.2) (type default)) (fill (type none)))
            ${drawn.join('\n')})`
    })
    return `(symbol "Made:${name}" (in_bom yes) (on_board yes)
        (property "Reference" "U" (at 0 5 0) ${PLAIN})
        (property "Value" "${name}" (at 0 -5 0) ${PLAIN})
        ${bodies.join('\n')})`
}

const LIBRARY = [
    librarySymbol('ONE', 3, [['1', '2']]),
    librarySymbol('TWO', 4, [['1', '3']]),
    librarySymbol('SIX', 5, [['4']]),
    librarySymbol('DUO', 6, [['1'], ['2']]),
    librarySymbol('TRI', 7, [['1'], ['2'], ['3']])
]
const PINS = { ONE: 2, TWO: 2, SIX: 1, DUO: 1, TRI: 1 }

/**
 * Reads a made-up sheet. Every pin has a wire with a label of its own.
 * @param {{ symbol: string, unit?: number, reference?: string, value: string }[]} symbols Placed symbols.
 * @returns {object[]} Rows.
 */
function sheetRows(symbols) {
    const nodes = symbols.map(
        ({ symbol, unit = 1, reference = 'U9', value }, index) => {
            const x = 101.6 + index * 50.8
            const wires = Array.from({ length: PINS[symbol] }, (_, row) => {
                const y = 101.6 + row * 2.54
                return `(wire (pts (xy ${x - 5.08} ${y}) (xy ${x - 10.16} ${y})))
                    (label "${value}_${row}" (at ${x - 10.16} ${y} 0) ${PLAIN})`
            })
            return `(symbol (lib_id "Made:${symbol}") (at ${x} 101.6 0) (unit ${unit})
                (in_bom yes) (on_board yes)
                (uuid "${index}0000000-2222-4222-8222-222222222222")
                (property "Reference" "${reference}" (at ${x} 90 0) ${PLAIN})
                (property "Value" "${value}" (at ${x} 93 0) ${PLAIN})
                (property "Own" "own ${value}" (at ${x} 115 0) ${PLAIN})
                (instances (project "made" (path "/${SHEET_ID}" (reference "${reference}") (unit ${unit})))))
                ${wires.join('\n')}`
        }
    )
    const source = `(kicad_sch (version 20250114) (generator "made")
        (uuid "${SHEET_ID}") (paper "A2") (lib_symbols ${LIBRARY.join('\n')})
        ${nodes.join('\n')} (sheet_instances (path "/" (page "1"))))`
    return parsed(new TextEncoder().encode(source))
}

/**
 * Reads the bytes of a sheet.
 * @param {Uint8Array} bytes Bytes of the file.
 * @returns {object[]} Rows.
 */
function parsed(bytes) {
    return KicadParser.parseArrayBuffer(
        'made.kicad_sch',
        bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength
        )
    )
}

/**
 * Exports rows and returns one of the files.
 * @param {object[]} rows Rows.
 * @param {string} ending Ending of the file name.
 * @returns {Uint8Array}
 */
function file(rows, ending) {
    return CircuitJsonKicadProjectExporter.export(rows).entries.find(
        ({ path }) => path.endsWith(ending)
    ).bytes
}

/**
 * Reads the root node of a file.
 * @param {Uint8Array} bytes Bytes of the file.
 * @returns {Array}
 */
function root(bytes) {
    return SExpressionParser.parse(new TextDecoder().decode(bytes))
}

/**
 * Lists the pin numbers of a library symbol, unit by unit.
 * @param {Array} symbol Symbol node.
 * @returns {string[][]}
 */
function pinsOf(symbol) {
    const units = Tree.children(symbol, 'symbol')
    return (units.length ? units : [symbol]).map((unit) =>
        Tree.children(unit, 'pin').map((pin) => Tree.child(pin, 'number')[1])
    )
}

/**
 * Describes the placed symbols of an exported sheet by their values.
 * @param {Uint8Array} bytes Bytes of the file.
 * @returns {Record<string, { shown: string, own: string, pins: string[][] }>} Reference as KiCad shows it, own field, and pins of the library symbol.
 */
function placedSymbols(bytes) {
    const sheet = root(bytes)
    const library = new Map(
        Tree.children(Tree.child(sheet, 'lib_symbols'), 'symbol').map(
            (symbol) => [symbol[1], pinsOf(symbol)]
        )
    )
    return Object.fromEntries(
        Tree.children(sheet, 'symbol').map((node) => {
            const fields = Object.fromEntries(
                Tree.children(node, 'property').map(([, name, value]) => [
                    name,
                    value
                ])
            )
            const pins = library.get(
                Tree.child(node, 'lib_name')?.[1] ??
                    Tree.child(node, 'lib_id')[1].split(':').at(-1)
            )
            const unit = Number(Tree.child(node, 'unit')[1])
            // KiCad adds a letter to every symbol with several units.
            const letter =
                pins.length > 1 ? String.fromCodePoint(64 + unit) : ''
            return [
                fields.Value,
                { shown: fields.Reference + letter, own: fields.Own, pins }
            ]
        })
    )
}

/**
 * Lists the references that KiCad shows.
 * @param {object[]} rows Rows.
 * @returns {Record<string, string>} References by value.
 */
function references(rows) {
    return Object.fromEntries(
        Object.entries(placedSymbols(file(rows, '.kicad_sch'))).map(
            ([value, { shown }]) => [value, shown]
        )
    )
}

/**
 * Lists the pins on every named net of a sheet.
 * @param {object[]} rows Rows.
 * @returns {string[]} Name of the net, and number of the pin.
 */
function nets(rows) {
    const names = new Map(
        rows
            .filter(({ type }) => type === 'source_net')
            .map((row) => [row.source_net_id, row.name])
    )
    const ports = new Map(
        rows
            .filter(({ type }) => type === 'source_port')
            .map((row) => [row.source_port_id, row.pin_number])
    )
    return rows
        .filter(({ type }) => type === 'source_trace')
        .flatMap((row) =>
            row.connected_source_port_ids.map(
                (id) =>
                    row.connected_source_net_ids
                        .map((net) => names.get(net))
                        .join() +
                    ': ' +
                    ports.get(id)
            )
        )
        .toSorted()
}

const SHARED = [
    { symbol: 'ONE', value: 'first' },
    { symbol: 'TWO', value: 'second' },
    { symbol: 'SIX', value: 'third' }
]

test('symbols with one unit get no letters from a shared reference', () => {
    assert.deepEqual(placedSymbols(file(sheetRows(SHARED), '.kicad_sch')), {
        first: { shown: 'U9', own: 'own first', pins: [['1', '2']] },
        second: { shown: 'U9', own: 'own second', pins: [['1', '3']] },
        third: { shown: 'U9', own: 'own third', pins: [['4']] }
    })
})

test('the exported library holds each of these symbols once', () => {
    const rows = sheetRows([
        ...SHARED,
        { symbol: 'ONE', value: 'again' },
        { symbol: 'ONE', value: 'other', reference: 'U9_1' }
    ])
    const symbols = Tree.children(root(file(rows, '.kicad_sym')), 'symbol')
    const names = symbols.map(([, name]) => name)

    assert.equal(new Set(names).size, names.length)
    assert.deepEqual(
        symbols
            .filter(([, name]) => name !== 'U9_1_1')
            .map((symbol) => pinsOf(symbol).flat().join())
            .toSorted(),
        ['1,2', '1,3', '4']
    )
    assert.deepEqual(placedSymbols(file(rows, '.kicad_sch')).other.pins, [
        ['1', '2']
    ])
})

test('one symbol placed several times keeps the shared reference', () => {
    const list = placedSymbols(
        file(
            sheetRows([
                { symbol: 'ONE', value: 'first' },
                { symbol: 'ONE', value: 'second' }
            ]),
            '.kicad_sch'
        )
    )

    assert.deepEqual(
        Object.values(list).map(({ shown, own }) => [shown, own]),
        [
            ['U9', 'own first'],
            ['U9', 'own second']
        ]
    )
})

test('units keep their letters beside a symbol with one unit', () => {
    assert.deepEqual(
        references(
            sheetRows([
                { symbol: 'SIX', value: 'alone' },
                { symbol: 'DUO', unit: 2, value: 'b' },
                { symbol: 'DUO', unit: 1, value: 'a' }
            ])
        ),
        { alone: 'U9', a: 'U9A', b: 'U9B' }
    )
})

test('a single unit keeps its letter beside a symbol with one unit', () => {
    assert.deepEqual(
        references(
            sheetRows([
                { symbol: 'SIX', value: 'alone' },
                { symbol: 'DUO', unit: 2, value: 'b' }
            ])
        ),
        { alone: 'U9', b: 'U9B' }
    )
})

test('symbols with different numbers of units are different parts', () => {
    const list = placedSymbols(
        file(
            sheetRows([
                { symbol: 'DUO', unit: 1, value: 'duo a' },
                { symbol: 'TRI', unit: 2, value: 'tri b' },
                { symbol: 'TRI', unit: 3, value: 'tri c' },
                { symbol: 'DUO', unit: 2, value: 'duo b' }
            ]),
            '.kicad_sch'
        )
    )

    assert.deepEqual(
        Object.fromEntries(
            Object.entries(list).map(([value, { shown, pins }]) => [
                value,
                [shown, pins.map((numbers) => numbers.join())]
            ])
        ),
        {
            'duo a': ['U9A', ['1', '2']],
            'duo b': ['U9B', ['1', '2']],
            'tri b': ['U9B', ['', '2', '3']],
            'tri c': ['U9C', ['', '2', '3']]
        }
    )
})

test('pins and nets are the same after opening the export', () => {
    const rows = sheetRows(SHARED)
    const reopened = parsed(file(rows, '.kicad_sch'))

    assert.deepEqual(nets(rows), [
        'first_0: 1',
        'first_1: 2',
        'second_0: 1',
        'second_1: 3',
        'third_0: 4'
    ])
    assert.deepEqual(nets(reopened), nets(rows))
    assert.deepEqual(references(reopened), references(rows))
})

test('rows state how many units a symbol has', () => {
    const rows = sheetRows([
        { symbol: 'ONE', value: 'first' },
        { symbol: 'TRI', unit: 2, value: 'second' }
    ])

    assert.deepEqual(
        rows
            .filter(({ type }) => type === 'schematic_component')
            .map(({ metadata: { kicad_symbol: symbol } }) => [
                symbol.unit,
                symbol.unitCount
            ]),
        [
            [undefined, 1],
            [2, 3]
        ]
    )
})

test('rows name the library symbol of every placed symbol', () => {
    const rows = sheetRows([
        { symbol: 'ONE', value: 'first' },
        { symbol: 'TWO', value: 'second' }
    ])

    assert.deepEqual(
        rows
            .filter(({ type }) => type === 'schematic_component')
            .map(({ metadata }) => metadata.kicad_symbol.libraryReference),
        ['Made:ONE', 'Made:TWO']
    )
})

test('rows that do not tell the number of units stay one part', () => {
    const rows = sheetRows([
        { symbol: 'DUO', unit: 1, value: 'a' },
        { symbol: 'DUO', unit: 2, value: 'b' }
    ])
    for (const { metadata } of rows) {
        delete metadata?.kicad_symbol?.unit
        delete metadata?.kicad_symbol?.unitCount
    }

    assert.deepEqual(references(rows), { a: 'U9A', b: 'U9B' })
})

/**
 * Lists the library symbols of a sheet, and which of them its symbols show.
 * @param {object[]} rows Rows.
 * @returns {{ library: string[], embedded: string[], placed: Record<string, string[]> }} Names in the library file and in the sheet, and library id and name by value.
 */
function symbolNames(rows) {
    const sheet = root(file(rows, '.kicad_sch'))
    const names = (node) =>
        Tree.children(node, 'symbol').map(([, name]) => name)
    return {
        library: names(root(file(rows, '.kicad_sym'))),
        embedded: names(Tree.child(sheet, 'lib_symbols')),
        placed: Object.fromEntries(
            Tree.children(sheet, 'symbol').map((node) => [
                Tree.children(node, 'property').find(
                    ([, name]) => name === 'Value'
                )[2],
                ['lib_id', 'lib_name'].map(
                    (name) => Tree.child(node, name)?.[1]
                )
            ])
        )
    }
}

/**
 * Lets every placed symbol of a sheet state a name.
 * @param {object[]} rows Rows, which are changed.
 * @param {(value: string) => string | undefined} nameOf Returns the name for a value.
 * @returns {object[]} The same rows.
 */
function withNames(rows, nameOf) {
    for (const { type, metadata } of rows) {
        if (type !== 'schematic_component') continue
        const { kicad_symbol: symbol } = metadata
        symbol.symbolName = nameOf(symbol.properties.Value.value)
    }
    return rows
}

test('every placed symbol with a shared reference can name its own', () => {
    const rows = withNames(
        sheetRows([
            { symbol: 'ONE', value: 'first' },
            { symbol: 'TWO', value: 'second' },
            { symbol: 'ONE', value: 'third' }
        ]),
        (value) => (value === 'second' ? 'TWO' : 'ONE')
    )

    assert.deepEqual(symbolNames(rows), {
        library: ['ONE', 'TWO'],
        embedded: ['ONE', 'TWO'],
        placed: {
            first: ['made:ONE', 'ONE'],
            second: ['made:TWO', 'TWO'],
            third: ['made:ONE', 'ONE']
        }
    })
})

test('different drawings with one stated name stay apart', () => {
    const rows = withNames(
        sheetRows([
            { symbol: 'ONE', value: 'first' },
            { symbol: 'TWO', value: 'second' },
            { symbol: 'SIX', value: 'third' }
        ]),
        (value) => (value === 'third' ? 'SAME_1' : 'SAME')
    )
    const { library, embedded, placed } = symbolNames(rows)

    assert.deepEqual(library, ['SAME', 'SAME_1', 'SAME_1_1'])
    assert.deepEqual(embedded, library)
    assert.deepEqual(
        Object.values(placed).map(([, name]) => name),
        library
    )
})

test('stated names lose the characters that KiCad does not allow', () => {
    const rows = withNames(
        sheetRows([{ symbol: 'ONE', value: 'first' }]),
        () => 'A/B:C D{slash}E<"F">'
    )

    assert.deepEqual(symbolNames(rows), {
        library: ['A_B_C_D{slash}E__F__'],
        embedded: ['A_B_C_D{slash}E__F__'],
        placed: {
            first: ['made:A_B_C_D{slash}E__F__', 'A_B_C_D{slash}E__F__']
        }
    })
})

test('names tell which units belong together when a unit is repeated', () => {
    const rows = withNames(
        sheetRows([
            { symbol: 'DUO', unit: 1, value: 'left a' },
            { symbol: 'DUO', unit: 2, value: 'right b' },
            { symbol: 'DUO', unit: 1, value: 'right a' },
            { symbol: 'DUO', unit: 2, value: 'left b' }
        ]),
        (value) => value.split(' ')[0]
    )
    const { embedded, placed } = symbolNames(rows)

    assert.deepEqual(embedded, ['left', 'right'])
    for (const [value, [, name]] of Object.entries(placed)) {
        assert.equal(name, value.split(' ')[0])
    }
    assert.deepEqual(references(rows), {
        'left a': 'U9A',
        'left b': 'U9B',
        'right a': 'U9A',
        'right b': 'U9B'
    })
})

test('units with different names that complete each other stay one part', () => {
    const rows = withNames(
        sheetRows([
            { symbol: 'DUO', unit: 1, value: 'a' },
            { symbol: 'DUO', unit: 2, value: 'b' }
        ]),
        (value) => 'PART_' + value
    )

    assert.deepEqual(symbolNames(rows).embedded, ['PART_a'])
    assert.deepEqual(references(rows), { a: 'U9A', b: 'U9B' })
})

test('a name of the part counts for all of its symbols', () => {
    const rows = withNames(
        sheetRows([
            { symbol: 'ONE', value: 'first' },
            { symbol: 'TWO', value: 'second' }
        ]),
        (value) => value
    )
    const source = rows.find(({ type }) => type === 'source_component')
    source.metadata = { kicad_symbol: { symbolName: 'WHOLE' } }

    assert.deepEqual(symbolNames(rows).library, ['WHOLE', 'WHOLE_1'])
})

test('symbols that state no name are named after their reference', () => {
    const rows = sheetRows([
        { symbol: 'ONE', value: 'first' },
        { symbol: 'TWO', value: 'second' }
    ])

    assert.deepEqual(symbolNames(rows).library, ['U9', 'U9_1'])
})
