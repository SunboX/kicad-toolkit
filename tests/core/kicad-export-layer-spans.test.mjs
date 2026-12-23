// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'

const { child, children } = SExpressionTree

/**
 * Exports a made-up board.
 * @param {number} layerCount Number of copper layers.
 * @param {object[]} rows Rows beside the board.
 * @returns {Array} Root node of the KiCad board.
 */
function exported(layerCount, rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(
        [
            {
                type: 'pcb_board',
                pcb_board_id: 'board',
                center: { x: 0, y: 0 },
                width: 20,
                height: 20,
                num_layers: layerCount
            },
            ...rows
        ],
        { projectName: 'made' }
    )
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_pcb'))

    return SExpressionParser.parse(new TextDecoder().decode(bytes))
}

/**
 * Lists the kind and the layers of all vias.
 * @param {Array} root Root node of the board.
 * @returns {string[][]}
 */
function viasOf(root) {
    return children(root, 'via').map((via) => [
        via[1] === 'blind' ? 'blind' : 'through',
        ...child(via, 'layers').slice(1)
    ])
}

/**
 * Describes one via.
 * @param {object} fields Layers and further fields.
 * @param {number} [x] Place.
 * @returns {object}
 */
function via(fields, x = 0) {
    return {
        type: 'pcb_via',
        pcb_via_id: 'via_' + x,
        x,
        y: 0,
        outer_diameter: 0.6,
        hole_diameter: 0.3,
        ...fields
    }
}

test('vias state both ends, and that they do not go through the board', () => {
    const cases = [
        [{ layers: ['top', 'bottom'] }, ['through', 'F.Cu', 'B.Cu']],
        [{ layers: ['top', 'inner2'] }, ['blind', 'F.Cu', 'In2.Cu']],
        [{ layers: ['bottom', 'inner1'] }, ['blind', 'In1.Cu', 'B.Cu']],
        [{ layers: ['inner2', 'inner1'] }, ['blind', 'In1.Cu', 'In2.Cu']],
        [
            { from_layer: 'inner1', to_layer: 'inner2' },
            ['blind', 'In1.Cu', 'In2.Cu']
        ],
        [
            { layers: ['inner8'], source_layers: ['In9.Cu', 'In11.Cu'] },
            ['blind', 'In9.Cu', 'In11.Cu']
        ]
    ]

    assert.deepEqual(
        viasOf(
            exported(
                14,
                cases.map(([fields], index) => via(fields, index))
            )
        ),
        cases.map(([, expected]) => expected)
    )
})

test('vias that list every layer name the two outer ones of them', () => {
    // KiCad opens no board with a via on more or less than two layers.
    const cases = [
        [
            ['top', 'inner1', 'inner2', 'bottom'],
            ['through', 'F.Cu', 'B.Cu']
        ],
        [
            ['inner1', 'top', 'inner2'],
            ['blind', 'F.Cu', 'In2.Cu']
        ],
        [['inner1'], ['through', 'F.Cu', 'B.Cu']],
        [[], ['through', 'F.Cu', 'B.Cu']]
    ]

    assert.deepEqual(
        viasOf(
            exported(
                4,
                cases.map(([layers], index) => via({ layers }, index))
            )
        ),
        cases.map(([, expected]) => expected)
    )
})

test('a hole that a route names with fewer layers stays one via', () => {
    const route = (from, to) => ({
        type: 'pcb_trace',
        pcb_trace_id: 'trace_' + from + to,
        route: [
            { route_type: 'wire', x: -3, y: 0, width: 0.2, layer: from },
            {
                route_type: 'via',
                x: 0,
                y: 0,
                outer_diameter: 0.6,
                hole_diameter: 0.3,
                from_layer: from,
                to_layer: to
            },
            { route_type: 'wire', x: 3, y: 0, width: 0.2, layer: to }
        ]
    })
    const vias = (...rows) => viasOf(exported(4, rows))
    const through = via({ layers: ['top', 'bottom'] })
    const shallow = via({ layers: ['top', 'inner1'] })

    assert.deepEqual(vias(through, route('top', 'inner1')), [
        ['through', 'F.Cu', 'B.Cu']
    ])
    assert.deepEqual(vias(shallow, route('top', 'inner2')), [
        ['blind', 'F.Cu', 'In2.Cu']
    ])
    // Vias on top of each other share one layer only and are two holes.
    assert.deepEqual(vias(shallow, route('inner1', 'bottom')), [
        ['blind', 'F.Cu', 'In1.Cu'],
        ['blind', 'In1.Cu', 'B.Cu']
    ])
})

test('pads read the exact layer beside the last one that CircuitJSON names', () => {
    const layers = [
        ['top', undefined, 'F.Cu'],
        ['inner3', undefined, 'In3.Cu'],
        ['inner8', undefined, 'In8.Cu'],
        ['inner8', 'In9.Cu', 'In9.Cu'],
        ['inner8', 'In30.Cu', 'In30.Cu'],
        // Copper never moves between the inside and the outside.
        ['bottom', 'In9.Cu', 'B.Cu'],
        ['inner8', 'F.Cu', 'In8.Cu']
    ]
    const root = exported(32, [
        { type: 'source_component', source_component_id: 's', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'c',
            source_component_id: 's',
            center: { x: 0, y: 0 },
            layer: 'top',
            rotation: 0,
            width: 9,
            height: 2
        },
        ...layers.map(([layer, source_layer], x) => ({
            type: 'pcb_smtpad',
            pcb_smtpad_id: 'pad_' + x,
            pcb_component_id: 'c',
            shape: 'rect',
            x,
            y: 0,
            width: 0.5,
            height: 0.5,
            layer,
            ...(source_layer ? { source_layer } : {})
        }))
    ])

    assert.deepEqual(
        children(child(root, 'footprint'), 'pad').map(
            (pad) => child(pad, 'layers')[1]
        ),
        layers.map(([, , expected]) => expected)
    )
})
