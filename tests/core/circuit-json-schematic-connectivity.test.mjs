// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonConformanceChecker,
    CircuitJsonModelAdapter
} from '../../src/legacy-parser.mjs'

test('CircuitJsonModelAdapter gives every pin of a part a port of its own', () => {
    const pins = [
        pin('U1', '1', 'SUPPLY', 0),
        pin('U1', '8', 'SUPPLY', 10),
        pin('R1', '1', '~', 20),
        pin('R1', '2', '~', 30)
    ]
    const model = sheet({
        components: [{ designator: 'U1' }, { designator: 'R1' }],
        pins,
        nets: pins.map((row, index) => net('NET_' + 'ABCD'[index], [row]))
    })

    assert.deepEqual(pinsByNet(model), {
        NET_A: ['U1.1'],
        NET_B: ['U1.8'],
        NET_C: ['R1.1'],
        NET_D: ['R1.2']
    })
    assert.deepEqual(CircuitJsonConformanceChecker.check(model).diagnostics, [])
})

test('CircuitJsonModelAdapter keeps the port id of a pin with a unique name', () => {
    const [unique, , repeated] = sheet({
        components: [{ designator: 'U1' }],
        pins: [
            pin('U1', '1', 'ALPHA', 0),
            pin('U1', '2', 'BETA', 10),
            pin('U1', '3', 'BETA', 20)
        ]
    })
        .filter((element) => element.type === 'source_port')
        .map((port) => port.source_port_id)

    assert.match(unique, /_source_component_u1_alpha$/u)
    assert.match(repeated, /_source_component_u1_beta_3$/u)
})

test('CircuitJsonModelAdapter separates nets that differ in punctuation only', () => {
    const pins = [pin('U1', '1', 'P', 0), pin('U1', '2', 'N', 10)]
    const model = sheet({
        components: [{ designator: 'U1' }],
        pins,
        nets: [net('PAIR+', [pins[0]]), net('PAIR-', [pins[1]])]
    })

    assert.deepEqual(pinsByNet(model), {
        'PAIR+': ['U1.1'],
        'PAIR-': ['U1.2']
    })
    assert.deepEqual(CircuitJsonConformanceChecker.check(model).diagnostics, [])
})

test('CircuitJsonModelAdapter represents a power symbol by its net label', () => {
    const model = sheet({
        components: [
            { designator: 'R1', ownerIndex: 'part' },
            { designator: '#PWR01', ownerIndex: 'rail', symbolKind: 'power' }
        ],
        pins: [
            pin('R1', '1', 'A', 0),
            { ...pin('#PWR01', '1', 'RAIL', 0), symbolKind: 'power' }
        ],
        lines: [{ x1: 0, y1: 0, x2: 0, y2: 2, ownerIndex: 'rail' }],
        texts: [
            {
                text: 'RAIL',
                x: 0,
                y: 4,
                ownerIndex: 'rail',
                propertyName: 'Value',
                symbolKind: 'power'
            }
        ]
    })

    assert.deepEqual(namesOf(model, 'source_component'), ['R1'])
    assert.equal(rowsOf(model, 'schematic_component').length, 1)
    assert.equal(rowsOf(model, 'source_port').length, 1)
    assert.equal(rowsOf(model, 'schematic_port').length, 1)
    assert.equal(rowsOf(model, 'schematic_line').length, 1)
    assert.deepEqual(
        rowsOf(model, 'schematic_net_label').map((label) => label.text),
        ['RAIL']
    )
    assert.deepEqual(namesOf(model, 'source_net'), ['RAIL'])
})

test('CircuitJsonModelAdapter leaves the value of a power flag a text', () => {
    const model = sheet({
        texts: [
            {
                text: 'FLAG',
                x: 0,
                y: 0,
                propertyName: 'Value',
                symbolKind: 'power',
                powerFlag: true
            }
        ]
    })

    assert.deepEqual(
        rowsOf(model, 'schematic_text').map((text) => text.text),
        ['FLAG']
    )
    assert.deepEqual(rowsOf(model, 'schematic_net_label'), [])
    assert.deepEqual(rowsOf(model, 'source_net'), [])
})

test('CircuitJsonModelAdapter links a label to the net that it sits on', () => {
    const labels = ['ALPHA', 'BETA'].map((text, index) => ({
        text,
        x: index,
        y: 0,
        recordType: '25',
        labelKind: 'local'
    }))
    const model = sheet({
        texts: labels,
        nets: [{ ...net('ALPHA', []), labels }]
    })
    const [sourceNet, ...others] = rowsOf(model, 'source_net')

    assert.deepEqual(others, [])
    assert.deepEqual(
        rowsOf(model, 'schematic_net_label').map((label) => [
            label.text,
            label.source_net_id
        ]),
        [
            ['ALPHA', sourceNet.source_net_id],
            ['BETA', sourceNet.source_net_id]
        ]
    )
})

/**
 * Projects a made-up native sheet into Circuit JSON.
 * @param {Record<string, object[]>} schematic Native schematic rows.
 * @returns {object[]}
 */
function sheet(schematic) {
    return CircuitJsonModelAdapter.fromRendererModel({
        sourceFormat: 'kicad',
        kind: 'schematic',
        fileType: 'kicad_sch',
        fileName: 'made-up.kicad_sch',
        summary: { title: 'Made up' },
        diagnostics: [],
        schematic
    })
}

/**
 * Builds one native pin.
 * @param {string} ownerDesignator Part designator.
 * @param {string} designator Pin number.
 * @param {string} name Pin name.
 * @param {number} y Pin y.
 * @returns {object}
 */
function pin(ownerDesignator, designator, name, y) {
    return { ownerDesignator, designator, name, x: 0, y, orientation: 'left' }
}

/**
 * Builds one native net with a wire.
 * @param {string} name Net name.
 * @param {object[]} pins Pins on the net.
 * @returns {object}
 */
function net(name, pins) {
    const y = pins[0]?.y ?? 0
    return {
        name,
        segments: [{ x1: 0, y1: y, x2: 5, y2: y }],
        labels: [],
        pins
    }
}

/**
 * Returns all rows of one type.
 * @param {object[]} model Circuit JSON elements.
 * @param {string} type Element type.
 * @returns {object[]}
 */
function rowsOf(model, type) {
    return model.filter((element) => element.type === type)
}

/**
 * Returns the names of all rows of one type.
 * @param {object[]} model Circuit JSON elements.
 * @param {string} type Element type.
 * @returns {string[]}
 */
function namesOf(model, type) {
    return rowsOf(model, type).map((element) => element.name)
}

/**
 * Follows every schematic trace to its net and its pins.
 * @param {object[]} model Circuit JSON elements.
 * @returns {Record<string, string[]>} Pins as part and number by net name.
 */
function pinsByNet(model) {
    const byId = (type) =>
        new Map(rowsOf(model, type).map((row) => [row[type + '_id'], row]))
    const components = byId('source_component')
    const nets = byId('source_net')
    const ports = byId('source_port')
    const traces = byId('source_trace')

    return Object.fromEntries(
        rowsOf(model, 'schematic_trace').map((row) => {
            const trace = traces.get(row.source_trace_id)
            const sourceNet = nets.get(trace.connected_source_net_ids[0])
            return [
                sourceNet.raw_name || sourceNet.name,
                trace.connected_source_port_ids.map((id) => {
                    const port = ports.get(id)
                    const part = components.get(port.source_component_id)
                    return part.name + '.' + port.pin_number
                })
            ]
        })
    )
}
