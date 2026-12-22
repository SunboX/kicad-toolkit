// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../../src/parser.mjs'

const FONT = '(effects (font (size 1.27 1.27)))'
const HIDDEN = '(effects (font (size 1.27 1.27)) (hide yes))'

/**
 * Writes one property of a placed symbol.
 * @param {string} name Property name.
 * @param {string} value Property value.
 * @param {{ visible?: boolean, mark?: string }} [options] Further settings.
 * @returns {string}
 */
function property(name, value, { visible = false, mark = '' } = {}) {
    return `(property ${mark} "${name}" "${value}" (at 0 0 0)
        ${visible ? FONT : HIDDEN})`
}

/**
 * Places one unit of a made-up library symbol.
 * @param {string} name Library symbol name.
 * @param {string} reference Reference of the part.
 * @param {string[]} [properties] Properties beside those of every symbol.
 * @param {number} [unit] Unit number.
 * @returns {string}
 */
function place(name, reference, properties = [], unit = 1) {
    return `(symbol (lib_id "Made:${name}") (at 50 50 0) (unit ${unit})
        (in_bom yes) (on_board yes) (uuid "made-${reference}-${unit}")
        ${property('Reference', reference, { visible: true })}
        ${property('Value', name, { visible: true })}
        ${property('Footprint', '')}
        ${properties.join('\n')})`
}

/**
 * Writes a sheet whose symbols have a unit for each of three pins.
 * @param {string[]} symbols Placed symbols.
 * @returns {string} KiCad schematic source.
 */
function sheet(symbols) {
    const units = [1, 2, 3].map(
        (number) => `(symbol "PART_${number}_1"
            (pin passive line (at 0 0 0) (length 2.54)
                (name "P${number}" ${FONT}) (number "${number}" ${FONT})))`
    )

    return `(kicad_sch (version 20250114) (generator "made") (paper "A4")
        (lib_symbols (symbol "Made:PART" ${units.join('\n')}))
        ${symbols.join('\n')})`
}

/**
 * Parses a sheet the way a host does that asks for the native model.
 * @param {string[]} symbols Placed symbols.
 * @returns {{ components: object[], texts: object[], parts: Map<string, object> }}
 */
function parse(symbols) {
    const { extensions, model } = Parser.parse(
        { fileName: 'made.kicad_sch', data: sheet(symbols) },
        { extensions: ['kicad.native-model'] }
    )
    const { components, texts } = extensions.kicad.native.schematic

    return {
        components,
        texts,
        parts: new Map(
            model
                .filter((row) => row.type === 'source_component')
                .map((row) => [row.name, row])
        )
    }
}

test('placed symbols keep hidden and visible properties by name', () => {
    const { components, texts } = parse([
        place('PART', 'R1', [
            property('House Code', 'C900001'),
            property('Tolerance', '1%', { visible: true }),
            property('Note', '')
        ])
    ])

    assert.deepEqual(components[0].properties, {
        Reference: 'R1',
        Value: 'PART',
        Footprint: '',
        'House Code': 'C900001',
        Tolerance: '1%',
        Note: ''
    })
    // A hidden property is part data and still no text of the drawing.
    assert.deepEqual(
        texts.map((text) => text.propertyName),
        ['Reference', 'Value', 'Tolerance']
    )
})

test('part numbers made of digits keep every character', () => {
    const { components, parts } = parse([
        place('PART', 'R1', [
            property('MPN', '0012345678'),
            property('Order Code', '12345678901234567890'),
            property('Ohms', '0')
        ])
    ])

    assert.equal(components[0].properties.MPN, '0012345678')
    assert.equal(components[0].properties['Order Code'], '12345678901234567890')
    assert.equal(components[0].properties.Ohms, '0')
    assert.equal(parts.get('R1').manufacturer_part_number, '0012345678')
})

test('part numbers of a symbol reach its source component', () => {
    const { parts } = parse([
        place('PART', 'R1', [
            property('MPN', 'MADE-1'),
            property('Alpha Supplier Part Number', 'AS-1, AS-2')
        ]),
        place('PART', 'R2')
    ])

    assert.equal(parts.get('R1').manufacturer_part_number, 'MADE-1')
    assert.deepEqual(parts.get('R1').legacy_supplier_part_numbers, {
        alpha_supplier: ['AS-1', 'AS-2']
    })
    // The library entry is no number of a manufacturer.
    assert.equal(
        Object.hasOwn(parts.get('R2'), 'manufacturer_part_number'),
        false
    )
    assert.equal(parts.get('R1').library_reference, 'Made:PART')
    assert.equal(parts.get('R2').library_reference, 'Made:PART')
    assert.equal(
        Object.hasOwn(parts.get('R2'), 'legacy_supplier_part_numbers'),
        false
    )
})

test('units keep their own properties and fill those of their part', () => {
    const { components, parts } = parse([
        place('PART', 'U1', [property('MPN', 'FROM-3')], 3),
        place(
            'PART',
            'U1',
            [
                property('MPN', 'FROM-2'),
                property('Alpha Supplier Part Number', 'AS-2')
            ],
            2
        ),
        place('PART', 'U1', [property('MPN', '')], 1)
    ])

    assert.deepEqual(
        components.map((component) => component.properties.MPN),
        ['FROM-3', 'FROM-2', '']
    )
    // The lowest unit that fills a property decides, wherever it stands.
    assert.equal(parts.size, 1)
    assert.equal(parts.get('U1').manufacturer_part_number, 'FROM-2')
    assert.deepEqual(parts.get('U1').legacy_supplier_part_numbers, {
        alpha_supplier: ['AS-2']
    })
})

test('parts without a number of their own do not share properties', () => {
    const { components, parts } = parse([
        place('PART', 'R?'),
        place('PART', 'R?', [property('MPN', 'MADE-2')])
    ])

    assert.equal(components[1].properties.MPN, 'MADE-2')
    assert.equal(
        Object.hasOwn(parts.get('R?'), 'manufacturer_part_number'),
        false
    )
})

test('a sheet without custom properties names its parts as before', () => {
    const { components, parts } = parse([place('PART', 'R1')])

    assert.deepEqual(components[0].properties, {
        Reference: 'R1',
        Value: 'PART',
        Footprint: ''
    })
    const { type, source_component_id: id, ...part } = parts.get('R1')
    assert.equal(type, 'source_component')
    assert.match(id, /source_component_r1$/u)
    assert.deepEqual(part, {
        name: 'R1',
        display_value: 'PART',
        footprint: 'Made:PART',
        library_reference: 'Made:PART',
        ftype: 'simple_resistor',
        resistance: 'PART'
    })
})

test('the description of a part does not change its type', () => {
    const { components, parts } = parse([
        place('PART', 'U1', [property('Description', 'LED driver')]),
        place('PART', 'U2', [property('Description', 'Cap free regulator')]),
        place('PART', 'R1', [property('Description', 'Switch pull-up')])
    ])

    assert.equal(components[0].properties.Description, 'LED driver')
    assert.equal(parts.get('U1').ftype, 'simple_chip')
    assert.equal(parts.get('U2').ftype, 'simple_chip')
    assert.equal(Object.hasOwn(parts.get('U2'), 'capacitance'), false)
    assert.equal(parts.get('R1').ftype, 'simple_resistor')
})

test('private fields are drawn with their text and are no part data', () => {
    const { components, texts } = parse([
        place('PART', 'R1', [
            property('Check', 'made reason', { visible: true, mark: 'private' })
        ])
    ])

    assert.deepEqual(Object.keys(components[0].properties), [
        'Reference',
        'Value',
        'Footprint'
    ])
    const drawn = texts.find((text) => text.propertyName === 'Check')
    assert.equal(drawn.text, 'made reason')
})
