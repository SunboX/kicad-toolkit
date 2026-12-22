// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonKicadModExporter,
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SelectedPartKicadExportAdapter,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'

const { child, children } = SExpressionTree

/**
 * Describes one pad of the made-up part. `pin` holds the fields of its source
 * port, without which it has no ports, and `drawn` those of a pin on the sheet.
 * @typedef {{ pad?: object, pin?: object, drawn?: object }} Contact
 */

/**
 * Builds the rows of one part.
 * @param {Contact[]} contacts Pads and pins of the part.
 * @returns {object[]}
 */
function partOf(contacts) {
    return [
        { type: 'source_component', source_component_id: 'sc', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'pc',
            source_component_id: 'sc',
            center: { x: 0, y: 0 },
            rotation: 0,
            layer: 'top'
        },
        ...(contacts.some(({ drawn }) => drawn)
            ? [
                  {
                      type: 'schematic_component',
                      schematic_component_id: 'sch',
                      source_component_id: 'sc',
                      center: { x: 0, y: 0 },
                      size: { width: 2, height: 4 }
                  }
              ]
            : []),
        ...contacts.flatMap(({ pad = {}, pin, drawn }, index) => [
            ...(pin
                ? [
                      {
                          type: 'source_port',
                          source_port_id: 'sp' + index,
                          source_component_id: 'sc',
                          name: 'PIN NAME ' + index,
                          ...pin
                      },
                      {
                          type: 'pcb_port',
                          pcb_port_id: 'pp' + index,
                          source_port_id: 'sp' + index,
                          pcb_component_id: 'pc',
                          x: index,
                          y: 0,
                          layers: ['top']
                      }
                  ]
                : []),
            ...(drawn
                ? [
                      {
                          type: 'schematic_port',
                          schematic_port_id: 'dp' + index,
                          schematic_component_id: 'sch',
                          source_port_id: 'sp' + index,
                          center: { x: -2, y: index },
                          ...drawn
                      }
                  ]
                : []),
            {
                type: 'pcb_smtpad',
                pcb_smtpad_id: 'pad' + index,
                pcb_component_id: 'pc',
                ...(pin ? { pcb_port_id: 'pp' + index } : {}),
                shape: 'rect',
                x: index,
                y: 0,
                width: 0.5,
                height: 1,
                layer: 'top',
                ...pad
            }
        ])
    ]
}

/**
 * Exports rows and reads one file of the project.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} suffix End of the file name.
 * @returns {Array} Root node.
 */
function fileOf(rows, suffix) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith(suffix))
    return SExpressionParser.parse(new TextDecoder().decode(bytes))
}

/**
 * Lists the numbers of all pads on the exported board.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function padsOf(rows) {
    return children(fileOf(rows, '.kicad_pcb'), 'footprint').flatMap(
        (footprint) => children(footprint, 'pad').map((pad) => String(pad[1]))
    )
}

/**
 * Lists the numbers of all pins in the exported symbol library.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function pinsOf(rows) {
    return children(fileOf(rows, '.kicad_sym'), 'symbol')
        .flatMap((symbol) => [symbol, ...children(symbol, 'symbol')])
        .flatMap((symbol) => children(symbol, 'pin'))
        .map((pin) => String(child(pin, 'number')[1]))
}

test('pads that say nothing about their pin have no number', () => {
    const rows = partOf([{}, { pad: { port_hints: ['1'] } }, {}])

    assert.deepEqual(padsOf(rows), ['', '1', ''])
    assert.deepEqual(padsOf(partOf([{}, {}])), ['', ''])
})

test('pads of the board without a name have no number and keep their net', () => {
    const rows = partOf([{ pad: { source_net_id: 'net' } }])
        .filter(({ type }) => type === 'pcb_smtpad')
        .map(({ pcb_component_id: part, ...pad }) => pad)
    const board = fileOf(
        [
            { type: 'source_net', source_net_id: 'net', name: 'GND' },
            { type: 'pcb_net', pcb_net_id: 'pn', source_net_id: 'net' },
            ...rows
        ],
        '.kicad_pcb'
    )
    const [pad] = children(children(board, 'footprint')[0], 'pad')

    assert.equal(pad[1], '')
    assert.equal(child(pad, 'net')[2], 'GND')
})

test('an empty list of names says that a pin has no number', () => {
    const unnamed = { pad: { port_hints: [] }, pin: { port_hints: [] } }
    const named = {
        pad: { port_hints: ['2'] },
        pin: { pin_number: 2, port_hints: ['2'] }
    }

    for (const contacts of [
        [unnamed, named, unnamed],
        // The pad or its pin alone tells it as well.
        [{ ...unnamed, pin: {} }, named, { ...unnamed, pad: {} }]
    ]) {
        const rows = partOf(contacts)
        assert.deepEqual(padsOf(rows), ['', '2', ''])
        // No pin can reach a pad without a number.
        assert.deepEqual(pinsOf(rows), ['2'])
    }
})

test('a pin and its pad share a free number when neither states one', () => {
    const rows = partOf([
        { pin: {} },
        { pad: { port_hints: ['1'] } },
        { pin: { pin_number: 3 } },
        { pin: {} }
    ])
    const pads = padsOf(rows)

    assert.equal(pads[1], '1')
    assert.equal(pads[2], '3')
    assert.equal(new Set(pads).size, 4)
    assert.equal(pads.includes(''), false)
    // The second pad names no pin, so the symbol has three.
    assert.deepEqual(
        pinsOf(rows).toSorted(),
        [pads[0], pads[2], pads[3]].toSorted()
    )
})

test('a pad takes the number that only the drawn pin states', () => {
    const rows = partOf([
        { pin: {}, drawn: { pin_number: 8 } },
        { pin: {}, drawn: {} },
        { pad: { port_hints: ['A', 'anode'] }, pin: {}, drawn: {} }
    ])
    const pads = padsOf(rows)

    assert.equal(pads[0], '8')
    assert.equal(pads[2], 'A')
    assert.equal(new Set(pads).size, 3)
    assert.deepEqual(pinsOf(rows).toSorted(), pads.toSorted())
})

test('pads that share a name keep it, and 0 is a name', () => {
    const contact = (name) => ({
        pad: { port_hints: [name] },
        pin: {
            port_hints: [name],
            ...(name === '0' ? { pin_number: 0 } : {})
        }
    })
    const rows = partOf(['0', 'EP', 'EP', '1'].map(contact))

    assert.deepEqual(padsOf(rows), ['0', 'EP', 'EP', '1'])
    assert.deepEqual(padsOf(partOf([{ pad: { number: 0 } }])), ['0'])
})

test('pins that share an id keep the numbers that they state', () => {
    const rows = partOf(
        ['+', '-', '1'].map((name) => ({
            pad: { port_hints: [name] },
            pin: {
                source_port_id: name === '1' ? 'one' : 'same',
                name,
                port_hints: [name]
            }
        }))
    )

    assert.deepEqual(padsOf(rows), ['+', '-', '1'])
    assert.deepEqual(pinsOf(rows), ['+', '-', '1'])
})

test('a footprint on its own has the same numbers', () => {
    const { entry } = CircuitJsonKicadModExporter.export(
        partOf([{}, { pad: { port_hints: ['1'] } }]),
        { fileName: 'made.kicad_mod' }
    )
    const footprint = SExpressionParser.parse(
        new TextDecoder().decode(entry.bytes)
    )

    assert.deepEqual(
        children(footprint, 'pad').map((pad) => pad[1]),
        ['', '1']
    )
})

test('pads without a number come back from KiCad without one', () => {
    const { entries } = CircuitJsonKicadProjectExporter.export(
        partOf([{}, { pad: { port_hints: ['1'] } }, {}]),
        { projectName: 'made' }
    )
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const back = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        bytes.slice().buffer
    )

    assert.deepEqual(
        [...back]
            .filter(({ type }) => type === 'pcb_smtpad')
            .map(({ port_hints: names }) => names.length > 0),
        [false, true, false]
    )
    assert.deepEqual(padsOf([...back]), ['', '1', ''])
})

test('a selected part numbers only the pads and pins that state a number', () => {
    const place = { x: 0, y: 0 }
    const { symbol, footprint } = SelectedPartKicadExportAdapter.adapt(
        {
            designator: 'U1',
            symbol: {
                name: 'Made',
                pins: [
                    { ...place, name: 'A', number: 0 },
                    { ...place, name: 'B' }
                ]
            },
            footprint: {
                name: 'Made',
                pads: [
                    { ...place, number: 0 },
                    { ...place, name: '2' },
                    { ...place, number: '', designator: '' }
                ]
            }
        },
        'Made'
    )

    assert.deepEqual(
        children(footprint.rawNode, 'pad').map((pad) => pad[1]),
        ['0', '2', '']
    )
    assert.deepEqual(
        [symbol.rawNode, ...children(symbol.rawNode, 'symbol')]
            .flatMap((node) => children(node, 'pin'))
            .map((pin) => child(pin, 'number')[1]),
        ['0', '']
    )
})
