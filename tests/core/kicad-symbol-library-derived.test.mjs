// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../../src/parser.mjs'
import {
    CircuitJsonKicadProjectExporter,
    KicadSelectedPartExporter,
    KicadSymbolLibraryParser
} from '../../src/legacy-parser.mjs'

const FONT = '(effects (font (size 1.27 1.27)))'
const HIDDEN = '(effects (font (size 1.27 1.27)) (hide yes))'
const VERSION = 20251024

/**
 * Writes a field.
 * @param {string} name Name of the field.
 * @param {string} value Text of the field.
 * @param {string} [at] Place and angle.
 * @param {string} [effects] Effects of the text.
 * @returns {string}
 */
function field(name, value, at = '0 0 0', effects = FONT) {
    return `(property "${name}" "${value}" (at ${at}) ${effects})`
}

/**
 * Writes a pin.
 * @param {string} number Number of the pin.
 * @param {string} at Connection point and angle.
 * @returns {string}
 */
function pin(number, at) {
    return `(pin passive line (at ${at}) (length 2.54)
        (name "P${number}" ${FONT}) (number "${number}" ${FONT}))`
}

/**
 * Writes a symbol with a drawing in two units, the first in two body styles.
 * @param {string} [name] Name of the symbol.
 * @returns {string}
 */
function base(name = 'CORE') {
    return `(symbol "${name}" (pin_numbers (hide yes))
        (pin_names (offset 1.016) (hide yes))
        (exclude_from_sim yes) (in_bom no) (on_board yes)
        ${field('Reference', 'U', '0 8.89 0')}
        ${field('Value', name, '0 -8.89 0')}
        ${field('Footprint', 'Made:BODY', '0 0 0', HIDDEN)}
        ${field('Datasheet', 'made.example/core', '0 0 0', HIDDEN)}
        ${field('Maker', 'Made up', '0 -11.43 0')}
        ${field('ki_keywords', 'made core', '0 0 0', HIDDEN)}
        (symbol "${name}_0_1"
            (rectangle (start -5.08 7.62) (end 5.08 -7.62)
                (stroke (width 0.254) (type default))
                (fill (type background))))
        (symbol "${name}_1_1" (text "SHOWN" (at 0 0 0) ${FONT})
            ${pin('1', '-7.62 5.08 0')} ${pin('2', '7.62 5.08 180')})
        (symbol "${name}_1_2" ${pin('1', '-7.62 2.54 0')})
        (symbol "${name}_2_1" ${pin('3', '-7.62 5.08 0')}))`
}

/**
 * Writes a symbol that extends another one.
 * @param {string} name Name of the symbol.
 * @param {string} baseName Name of the symbol it extends.
 * @param {...string} content Fields and further content.
 * @returns {string}
 */
function derived(name, baseName, ...content) {
    return `(symbol "${name}" (extends "${baseName}") ${content.join(' ')})`
}

/**
 * Writes a library.
 * @param {string[]} symbols Symbol sources.
 * @param {number} [version] Format version.
 * @returns {string}
 */
function library(symbols, version = VERSION) {
    return `(kicad_symbol_lib (version ${version}) (generator "made")
        ${symbols.join('\n')})`
}

/**
 * Reads a library into its native model.
 * @param {string[]} symbols Symbol sources.
 * @param {number} [version] Format version.
 * @returns {{ model: Record<string, any>, symbol: (name: string) => Record<string, any> }}
 */
function read(symbols, version) {
    const model = KicadSymbolLibraryParser.parse(library(symbols, version), {
        fileName: 'made.kicad_sym'
    })
    return {
        model,
        symbol: (name) => model.symbols.find((entry) => entry.name === name)
    }
}

/**
 * Reads a library into its document with CircuitJSON rows.
 * @param {string} source Library source.
 * @returns {Record<string, any>}
 */
function open(source) {
    return Parser.parse({
        fileName: 'made.kicad_sym',
        data: new TextEncoder().encode(source)
    })
}

/**
 * Describes what the preview draws for one symbol, seen from its origin.
 * @param {Record<string, any>[]} rows CircuitJSON rows.
 * @param {string} name Name of the symbol.
 * @returns {string[]}
 */
function drawing(rows, name) {
    const { schematic_symbol_id: id } = rows.find(
        (row) => row.type === 'schematic_symbol' && row.name === name
    )
    const origins = new Map(
        rows
            .filter((row) => row.type === 'schematic_component')
            .map((row) => [row.schematic_component_id, row.origin])
    )
    return rows
        .filter(
            (row) =>
                row.schematic_symbol_id === id &&
                row.type !== 'schematic_symbol'
        )
        .map((row) => {
            const origin = origins.get(row.schematic_component_id)
            const at = row.center || row.position || { x: row.x1, y: row.y1 }
            const place = [at.x - origin.x, at.y - origin.y].map(
                (value) => Math.round(value * 1000) / 1000 + 0
            )
            return [
                row.type,
                ...place,
                row.text ?? row.display_pin_label ?? ''
            ].join(' ')
        })
}

/**
 * Returns the fields of a symbol by name.
 * @param {Record<string, any>} symbol Parsed symbol.
 * @returns {Record<string, string>}
 */
function values(symbol) {
    return Object.fromEntries(
        symbol.propertyRows.map(({ name, value }) => [name, value])
    )
}

/**
 * Returns the warnings of a model.
 * @param {{ diagnostics: Record<string, any>[] }} model Parsed model.
 * @returns {Record<string, any>[]}
 */
function warnings({ diagnostics }) {
    return diagnostics.filter(({ severity }) => severity !== 'info')
}

test('a derived symbol has the pins, shapes, texts, and units of its base', () => {
    const { model, symbol } = read([
        derived('PART', 'CORE', field('Value', 'PART')),
        base()
    ])
    const [part, core] = ['PART', 'CORE'].map(symbol)

    assert.equal(part.baseName, 'CORE')
    assert.equal('baseName' in core, false)
    for (const key of ['pins', 'graphics', 'texts', 'textBoxes']) {
        assert.deepEqual(part[key], core[key])
    }
    assert.equal(part.pinCount, 4)
    assert.equal(model.summary.pinCount, 8)
    assert.deepEqual(
        part.units.map(({ name, unit, convert }) => [name, unit, convert]),
        [
            ['PART_0_1', 0, 1],
            ['PART_1_1', 1, 1],
            ['PART_1_2', 1, 2],
            ['PART_2_1', 2, 1]
        ]
    )
    assert.deepEqual(warnings(model), [])
})

test('a derived symbol has the settings of its base', () => {
    const { symbol } = read([
        base(),
        derived('PART', 'CORE'),
        derived('OTHER', 'CORE', '(in_bom yes)'),
        derived('LAST', 'PART')
    ])
    for (const name of ['PART', 'OTHER', 'LAST']) {
        const { pinNamesHidden, pinNumbersHidden, pinNameOffset } = symbol(name)
        const { excludeFromSim, inBom, onBoard } = symbol(name)
        assert.deepEqual(
            [pinNamesHidden, pinNumbersHidden, pinNameOffset],
            [true, true, 1.016]
        )
        assert.deepEqual([excludeFromSim, inBom, onBoard], [true, false, true])
    }
})

test('fields of a derived symbol replace those of its base', () => {
    const { symbol } = read([
        base(),
        derived(
            'PART',
            'CORE',
            field('Reference', 'IC', '2.54 10.16 90'),
            field('Value', 'PART'),
            field('Footprint', ''),
            field('Maker', ''),
            field('ki_keywords', ''),
            field('Grade', 'A')
        )
    ])
    const part = symbol('PART')

    // KiCad fills in its own fields where they are empty, but no others.
    assert.deepEqual(values(part), {
        Reference: 'IC',
        Value: 'PART',
        Footprint: 'Made:BODY',
        Datasheet: 'made.example/core',
        Maker: '',
        ki_keywords: 'made core',
        Grade: 'A'
    })
    assert.deepEqual(part.properties, values(part))
    assert.equal(part.propertyCount, 7)
    assert.deepEqual(part.propertyRows[0].at, {
        x: 2.54,
        y: 10.16,
        rotation: 90
    })
    assert.deepEqual(
        part.propertyRows
            .filter(({ hidden }) => hidden)
            .map(({ name }) => name),
        ['Footprint', 'Datasheet', 'ki_keywords']
    )
})

test('a tilde is an empty field in older files only', () => {
    const symbols = [base(), derived('PART', 'CORE', field('Datasheet', '~'))]
    const datasheets = [20231120, VERSION].map(
        (version) => values(read(symbols, version).symbol('PART')).Datasheet
    )
    assert.deepEqual(datasheets, ['made.example/core', '~'])
})

test('fields pass through several steps of inheritance in any file order', () => {
    const { model, symbol } = read([
        derived('THIRD', 'SECOND', field('Value', 'THIRD')),
        derived(
            'SECOND',
            'FIRST',
            field('Value', 'SECOND'),
            field('Maker', 'Second maker')
        ),
        derived(
            'FIRST',
            'CORE',
            field('Value', 'FIRST'),
            field('Reference', 'IC'),
            field('Maker', 'First maker')
        ),
        base()
    ])
    const third = symbol('THIRD')

    assert.equal(third.baseName, 'SECOND')
    assert.equal(third.pinCount, 4)
    assert.deepEqual(
        ['Reference', 'Value', 'Maker', 'Footprint'].map(
            (name) => values(third)[name]
        ),
        ['IC', 'THIRD', 'Second maker', 'Made:BODY']
    )
    assert.deepEqual(warnings(model), [])
})

test('names of base symbols are found with escaped slashes and repeated names', () => {
    const { symbol } = read([
        base('LEFT{slash}RIGHT'),
        derived('PART', 'LEFT/RIGHT'),
        base('TWICE'),
        base('TWICE').replace('"P1"', '"LAST"'),
        derived('OTHER', 'TWICE')
    ])
    assert.equal(symbol('PART').pinCount, 4)
    // KiCad keeps the last one of two symbols with the same name.
    assert.equal(symbol('OTHER').pins[0].name, 'LAST')
})

test('a missing base symbol is a warning, and the fields stay', () => {
    const { model, symbol } = read([
        base(),
        derived('LOST', 'ABSENT', field('Value', 'LOST')),
        derived('AFTER', 'LOST', field('Reference', 'IC'))
    ])

    assert.deepEqual(warnings(model), [
        {
            severity: 'warning',
            code: 'kicad.symbol-library.missing-base-symbol',
            message:
                'Symbols "LOST", "AFTER" cannot be drawn: the base symbol "ABSENT" is not in this library.',
            details: { baseName: 'ABSENT', symbols: ['LOST', 'AFTER'] }
        }
    ])
    assert.equal(symbol('CORE').pinCount, 4)
    assert.equal(symbol('LOST').pinCount, 0)
    assert.deepEqual(values(symbol('AFTER')), {
        Value: 'LOST',
        Reference: 'IC'
    })
})

test('a long list of symbols without a base is cut in the message only', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G']
    const { model } = read(names.map((name) => derived(name, 'ABSENT')))
    const [warning, ...others] = warnings(model)

    assert.deepEqual(others, [])
    assert.match(
        warning.message,
        /^Symbols "A", "B", "C", "D", "E" and 2 more /u
    )
    assert.deepEqual(warning.details.symbols, names)
})

test('base symbols in a circle are a warning', () => {
    const { model, symbol } = read([
        derived('INTO', 'RING2'),
        derived('RING1', 'RING2'),
        derived('RING2', 'RING1'),
        derived('SELF', 'SELF', field('Value', 'SELF')),
        base()
    ])

    assert.deepEqual(
        warnings(model).map(({ code, details }) => [code, details]),
        [
            [
                'kicad.symbol-library.circular-base-symbols',
                { baseName: 'RING1', symbols: ['INTO', 'RING1', 'RING2'] }
            ],
            [
                'kicad.symbol-library.circular-base-symbols',
                { baseName: 'SELF', symbols: ['SELF'] }
            ]
        ]
    )
    assert.deepEqual(values(symbol('SELF')), { Value: 'SELF' })
    assert.equal(symbol('CORE').pinCount, 4)
})

test('the preview draws a derived symbol like its base', () => {
    const { model: rows, diagnostics } = open(
        library([
            base(),
            derived('PART', 'CORE', field('Value', 'PART', '0 -8.89 0')),
            derived('LOST', 'ABSENT')
        ])
    )
    const renamed = drawing(rows, 'CORE').map((row) =>
        row.replace(/ CORE$/u, ' PART')
    )

    assert.deepEqual(drawing(rows, 'PART'), renamed)
    assert.equal(
        renamed.filter((row) => row.startsWith('schematic_component')).length,
        2
    )
    const part = rows.find(
        (row) => row.type === 'source_component' && row.name === 'PART'
    )
    assert.equal(
        rows.filter(
            (row) =>
                row.type === 'source_port' &&
                row.source_component_id === part.source_component_id
        ).length,
        3
    )
    assert.deepEqual(
        diagnostics
            .filter(({ severity }) => severity === 'warning')
            .map(({ code }) => code),
        ['kicad.symbol-library.missing-base-symbol']
    )
})

test('a derived symbol comes back from KiCad with its drawing and fields', () => {
    const { model: rows } = open(
        library([
            base(),
            derived('PART', 'CORE', field('Value', 'PART', '0 -8.89 0'))
        ])
    )
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_sym'))
    const { model: back } = open(new TextDecoder().decode(bytes))

    assert.deepEqual(drawing(back, 'PART').sort(), drawing(rows, 'PART').sort())
    const { metadata } = back.find(
        (row) => row.type === 'schematic_symbol' && row.name === 'PART'
    )
    assert.equal(metadata.kicad_symbol.properties.Footprint.value, 'Made:BODY')
    assert.equal(metadata.kicad_symbol.inBom, false)
})

test('the export of one derived symbol does not need its base', () => {
    const { symbol } = read([
        base(),
        derived('PART', 'CORE', field('Value', 'PART'))
    ])
    const { entry, diagnostics } = KicadSelectedPartExporter.exportSymbol({
        designator: 'U1',
        symbol: symbol('PART')
    })
    const source = new TextDecoder().decode(entry.bytes)
    const [alone] = KicadSymbolLibraryParser.parse(source).symbols

    assert.deepEqual(diagnostics, [])
    assert.doesNotMatch(source, /extends/u)
    assert.deepEqual(alone.pins, symbol('PART').pins)
    assert.deepEqual(alone.propertyRows, symbol('PART').propertyRows)
    assert.deepEqual(
        alone.units.map(({ name }) => name),
        ['PART_0_1', 'PART_1_1', 'PART_1_2', 'PART_2_1']
    )
})
