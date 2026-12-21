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

/**
 * Exports rows and reads the files of the project.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {{ sheet: Array, nets: string[], project: object }}
 */
function exported(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const text = (extension) =>
        new TextDecoder().decode(
            entries.find(({ path }) => path.endsWith(extension)).bytes
        )
    const data = text('.kicad_sch')
    return {
        sheet: SExpressionParser.parse(data),
        nets: netsOf(Parser.parse({ fileName: 'made.kicad_sch', data }).model),
        project: JSON.parse(text('.kicad_pro'))
    }
}

/**
 * Lists the pins of every net with the name of the net, if it has one.
 * @param {object[]} rows CircuitJSON rows of the exported sheet.
 * @returns {string[]}
 */
function netsOf(rows) {
    const find = (type, id) =>
        rows.find((row) => row.type === type && row[type + '_id'] === id)
    return rows
        .filter((row) => row.type === 'source_trace')
        .map((trace) => {
            const pins = trace.connected_source_port_ids.map((id) => {
                const port = find('source_port', id)
                const part = find('source_component', port.source_component_id)
                return `${part.name}.${port.pin_number}`
            })
            const names = trace.connected_source_net_ids
                .map((id) => find('source_net', id).name)
                .filter((name) => !/^UnknownNet\d+$/u.test(name))
            return `${names.join('+')}: ${pins.sort().join(' ')}`
        })
        .sort()
}

/**
 * Writes a part with one pin on its left and one on its right side.
 * @param {string} name Reference of the part.
 * @param {number} x Horizontal place.
 * @param {number} y Vertical place.
 * @returns {object[]}
 */
function part(name, x, y) {
    const pin = (number, side) => [
        {
            type: 'source_port',
            source_port_id: `${name}.${number}`,
            source_component_id: name,
            name: 'P' + number,
            pin_number: number
        },
        {
            type: 'schematic_port',
            schematic_component_id: 'drawn_' + name,
            source_port_id: `${name}.${number}`,
            center: { x: x + side * 2, y },
            pin_length: 3,
            facing_direction: side < 0 ? 'left' : 'right'
        }
    ]
    return [
        {
            type: 'source_component',
            source_component_id: name,
            name,
            ftype: 'simple_chip'
        },
        {
            type: 'schematic_component',
            schematic_component_id: 'drawn_' + name,
            source_component_id: name,
            center: { x, y },
            size: { width: 0, height: 0 }
        },
        {
            type: 'schematic_rect',
            schematic_component_id: 'drawn_' + name,
            center: { x, y },
            width: 4,
            height: 4
        },
        ...pin(1, -1),
        ...pin(2, 1)
    ]
}

/**
 * Writes a net with the wires that draw it.
 * @param {string} id Id of the net.
 * @param {string} name Name of the net.
 * @param {string[]} ports Connected ports.
 * @param {number[][][]} [chains] Points of the wires.
 * @param {object} [extra] Further fields of the schematic trace.
 * @returns {object[]}
 */
function net(id, name, ports, chains = [], extra = {}) {
    return [
        { type: 'source_net', source_net_id: 'net_' + id, name },
        {
            type: 'source_trace',
            source_trace_id: 'trace_' + id,
            connected_source_port_ids: ports,
            connected_source_net_ids: ['net_' + id]
        },
        {
            type: 'schematic_trace',
            schematic_trace_id: 'drawn_trace_' + id,
            source_trace_id: 'trace_' + id,
            edges: chains.flatMap((points) =>
                points.slice(1).map(([x, y], index) => ({
                    from: { x: points[index][0], y: points[index][1] },
                    to: { x, y }
                }))
            ),
            ...extra
        }
    ]
}

/**
 * Returns the places of all nodes of a kind.
 * @param {Array} sheet KiCad sheet.
 * @param {string} name Node name.
 * @returns {number[][]}
 */
function placesOf(sheet, name) {
    return SExpressionTree.children(sheet, name)
        .map((node) =>
            SExpressionTree.child(node, 'at').slice(1, 3).map(Number)
        )
        .sort(([x1, y1], [x2, y2]) => x1 - x2 || y1 - y2)
}

/**
 * Lists the power symbols of a sheet with their place and their text.
 * @param {Array} sheet KiCad sheet.
 * @returns {string[]}
 */
function powerSymbolsOf(sheet) {
    return SExpressionTree.children(sheet, 'symbol')
        .filter((node) =>
            SExpressionTree.propertyValue(node, 'Reference').startsWith('#')
        )
        .map((node) => {
            const at = SExpressionTree.child(node, 'at').slice(1, 3)
            return `${SExpressionTree.propertyValue(node, 'Value')} ${at.join(' ')}`
        })
        .sort()
}

test('Wires reach the pins that their trace connects', () => {
    const { nets } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 40),
        // The last point is off by the rounding of another program.
        ...net(
            'a',
            '',
            ['U1.2', 'U2.1'],
            [
                [
                    [25, 20],
                    [40, 20],
                    [40, 40],
                    [54.996, 40.004]
                ]
            ]
        )
    ])
    assert.deepEqual(nets, [': U1.2 U2.1'])
})

test('A wire that ends on another one gets the junction that KiCad needs', () => {
    const { sheet, nets } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 20),
        ...part('U3', 60, 40),
        ...net(
            'a',
            '',
            ['U1.2', 'U2.1', 'U3.1'],
            [
                [
                    [25, 20],
                    [55, 20]
                ],
                [
                    [40, 20],
                    [40, 40],
                    [55, 40]
                ]
            ]
        )
    ])
    assert.deepEqual(placesOf(sheet, 'junction'), [[40, 20]])
    assert.deepEqual(nets, [': U1.2 U2.1 U3.1'])
})

test('Wires of two nets that cross stay apart', () => {
    const { sheet, nets } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 20),
        ...part('U3', 20, 40),
        ...part('U4', 60, 40),
        ...net(
            'a',
            '',
            ['U1.2', 'U4.1'],
            [
                [
                    [25, 20],
                    [35, 20],
                    [35, 40],
                    [55, 40]
                ]
            ]
        ),
        ...net(
            'b',
            '',
            ['U3.2', 'U2.1'],
            [
                [
                    [25, 40],
                    [30, 40],
                    [30, 30],
                    [45, 30],
                    [45, 20],
                    [55, 20]
                ]
            ]
        )
    ])
    assert.deepEqual(placesOf(sheet, 'junction'), [])
    assert.deepEqual(nets, [': U1.2 U4.1', ': U2.1 U3.2'])
})

test('Parts of a net that do not touch are joined by its name', () => {
    const { sheet, nets } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 20),
        ...part('U3', 100, 20),
        ...net(
            'a',
            'SUPPLY',
            ['U1.2', 'U2.1', 'U3.1'],
            [
                [
                    [25, 20],
                    [55, 20]
                ]
            ]
        )
    ])
    assert.deepEqual(powerSymbolsOf(sheet), ['SUPPLY 25 20', 'SUPPLY 95 20'])
    assert.deepEqual(nets, ['SUPPLY: U1.2 U2.1 U3.1'])
})

test('Two nets with the same name stay two nets', () => {
    const { nets } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 20),
        ...part('U3', 20, 40),
        ...part('U4', 60, 40),
        ...net('a', 'SAME', ['U1.2', 'U2.1']),
        ...net('b', 'SAME', ['U3.2', 'U4.1'])
    ])
    assert.equal(nets.length, 2)
    assert.equal(nets[0], 'SAME: U1.2 U2.1')
    assert.match(nets[1], /^SAME_\d+: U3\.2 U4\.1$/u)
})

test('A label names what it touches and becomes a power symbol beside it', () => {
    const label = (id, x, y) => ({
        type: 'schematic_net_label',
        source_net_id: 'net_' + id,
        text: id.toUpperCase(),
        center: { x, y }
    })
    const { sheet, nets } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 20),
        ...net('one', 'ONE', ['U1.1']),
        ...net(
            'two',
            'TWO',
            ['U1.2', 'U2.1'],
            [
                [
                    [25, 20],
                    [55, 20]
                ]
            ]
        ),
        label('one', 15, 23),
        label('two', 30, 20)
    ])
    assert.deepEqual(placesOf(sheet, 'global_label'), [[30, 20]])
    assert.deepEqual(powerSymbolsOf(sheet), ['ONE 15 20'])
    assert.deepEqual(nets, ['ONE: U1.1', 'TWO: U1.2 U2.1'])
})

test('Lines are wires only in a document without traces', () => {
    const line = (x1, y1, x2, y2, extra = {}) => ({
        type: 'schematic_line',
        x1,
        y1,
        x2,
        y2,
        ...extra
    })
    const parts = [...part('U1', 20, 20), ...part('U2', 60, 20)]
    const lines = [
        line(25, 20, 40, 20),
        line(40, 20, 55, 20),
        line(10, 60, 70, 60, { is_page_graphic: true })
    ]

    const untraced = exported([...parts, ...lines])
    assert.equal(SExpressionTree.children(untraced.sheet, 'wire').length, 2)
    assert.equal(SExpressionTree.children(untraced.sheet, 'polyline').length, 1)
    assert.deepEqual(untraced.nets, [': U1.2 U2.1'])

    const traced = exported([
        ...parts,
        ...lines,
        ...net(
            'a',
            '',
            ['U1.1', 'U2.2'],
            [
                [
                    [15, 20],
                    [15, 10],
                    [65, 10],
                    [65, 20]
                ]
            ]
        )
    ])
    assert.equal(SExpressionTree.children(traced.sheet, 'wire').length, 3)
    assert.equal(SExpressionTree.children(traced.sheet, 'polyline').length, 3)
    assert.deepEqual(traced.nets, [': U1.1 U2.2'])
})

test('Wires take the width of the line that draws them', () => {
    const { sheet, project } = exported([
        ...part('U1', 20, 20),
        ...part('U2', 60, 20),
        ...net(
            'a',
            '',
            ['U1.2', 'U2.1'],
            [
                [
                    [25, 20],
                    [40, 20],
                    [55, 20]
                ]
            ]
        ),
        {
            type: 'schematic_line',
            x1: 40,
            y1: 20,
            x2: 25,
            y2: 20,
            stroke_width: 0.4
        }
    ])
    assert.deepEqual(
        SExpressionTree.children(sheet, 'wire').map((wire) =>
            Number(
                SExpressionTree.child(
                    SExpressionTree.child(wire, 'stroke'),
                    'width'
                )[1]
            )
        ),
        [0.4, 0]
    )
    // KiCad draws a wire with a width of zero as the net class says.
    const [netClass] = project.net_settings.classes
    assert.ok(netClass.wire_width > 0)
    assert.ok(netClass.bus_width > netClass.wire_width)
})

test('Pins without a place get a box that the wires reach', () => {
    const undrawn = ['1', '2'].map((number) => ({
        type: 'source_port',
        source_port_id: 'U2.' + number,
        source_component_id: 'U2',
        name: 'P' + number,
        pin_number: Number(number)
    }))
    const { nets } = exported([
        ...part('U1', 20, 20),
        {
            type: 'source_component',
            source_component_id: 'U2',
            name: 'U2',
            ftype: 'simple_chip'
        },
        {
            type: 'schematic_component',
            schematic_component_id: 'drawn_U2',
            source_component_id: 'U2',
            center: { x: 60, y: 20 },
            size: { width: 0, height: 0 }
        },
        ...undrawn,
        ...net(
            'a',
            'A',
            ['U1.2', 'U2.1'],
            [
                [
                    [25, 20],
                    [54, 20]
                ]
            ]
        ),
        ...net('b', 'B', ['U1.1', 'U2.2'])
    ])
    assert.deepEqual(nets, [': U1.2 U2.1', 'B: U1.1 U2.2'])
})
