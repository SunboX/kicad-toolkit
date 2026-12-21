// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const { child, children } = SExpressionTree

/**
 * Exports rows and returns the text of the KiCad board.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string}
 */
function boardOf(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    return new TextDecoder().decode(entry.bytes)
}

/**
 * Reads a KiCad board and exports its rows again.
 * @param {string} text KiCad board.
 * @returns {string}
 */
function thereAndBack(text) {
    return boardOf([
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(text)
        )
    ])
}

/**
 * Builds rows with one turned part, one pad, a line, and an outline.
 * @param {string} software Name of the software that wrote the rows.
 * @param {object} [part] Fields of the part and of its pad.
 * @returns {object[]}
 */
function rowsBy(software, part = {}) {
    const { layer = 'top', rotation = 30 } = part
    return [
        { type: 'source_project_metadata', software_used_string: software },
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 20, y: 10 },
            width: 40,
            height: 20
        },
        { type: 'source_component', source_component_id: 's1', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'p1',
            source_component_id: 's1',
            center: { x: 10, y: 5 },
            layer,
            rotation
        },
        {
            type: 'pcb_smtpad',
            pcb_smtpad_id: 'pad1',
            pcb_component_id: 'p1',
            shape: 'rotated_rect',
            x: 12,
            y: 6,
            width: 2,
            height: 1,
            ccw_rotation: 30,
            layer,
            port_hints: ['1']
        },
        {
            type: 'pcb_trace',
            pcb_trace_id: 't1',
            route: [
                { route_type: 'wire', x: 1, y: 2, width: 0.2, layer: 'top' },
                { route_type: 'wire', x: 4, y: 7, width: 0.2, layer: 'top' }
            ]
        }
    ]
}

for (const side of ['F', 'B']) {
    for (const turn of [0, 30, 90, 135, 180, 270]) {
        test(`a ${side === 'F' ? 'top' : 'bottom'} part turned by ${turn} degrees comes back to KiCad as it was`, () => {
            const board = FakeKicadBoard.withPart({ side, turn })

            assert.deepEqual(
                FakeKicadBoard.parts(thereAndBack(board)),
                FakeKicadBoard.parts(board)
            )
        })
    }
}

test('tracks, vias, drawings, and the outline of a KiCad board keep their places', () => {
    const board = SExpressionParser.parse(
        thereAndBack(FakeKicadBoard.withPart())
    )
    const places = (kind, ...fields) =>
        children(board, kind).map((node) =>
            fields.map((field) =>
                FakeKicadBoard.numbers(child(node, field)).slice(0, 2)
            )
        )
    const silkscreen = children(board, 'gr_line').filter(
        (node) => child(node, 'layer')[1] === 'F.SilkS'
    )
    const corners = children(board, 'gr_line')
        .filter((node) => child(node, 'layer')[1] === 'Edge.Cuts')
        .map((node) => FakeKicadBoard.numbers(child(node, 'start')).join())

    assert.deepEqual(places('segment', 'start', 'end'), [
        [
            [12, 15.5],
            [20, 8]
        ]
    ])
    assert.deepEqual(places('via', 'at'), [[[20, 8]]])
    assert.deepEqual(
        silkscreen.map((node) => [
            FakeKicadBoard.numbers(child(node, 'start')),
            FakeKicadBoard.numbers(child(node, 'end'))
        ]),
        [
            [
                [5, 92],
                [60, 95]
            ]
        ]
    )
    assert.deepEqual(corners.toSorted(), [
        '0,0',
        '0,100',
        '70,100',
        '90,0',
        '90,70'
    ])
})

for (const software of ['@tscircuit/core@0.0.1', '', 'Other Tool']) {
    test(`rows of ${software || 'unnamed software'} count y upward`, () => {
        const board = boardOf(rowsBy(software))
        const [part] = FakeKicadBoard.parts(board)
        const [segment] = children(SExpressionParser.parse(board), 'segment')

        assert.deepEqual(part.at, [10, -5, 30])
        assert.deepEqual(part.pads[0].copper, [12, -6])
        assert.equal(part.pads[0].angle, 30)
        assert.deepEqual(FakeKicadBoard.numbers(child(segment, 'end')), [4, -7])
    })
}

test('a bottom part of tscircuit keeps the turn that is seen from the top', () => {
    const [part] = FakeKicadBoard.parts(
        boardOf(rowsBy('@tscircuit/core@0.0.1', { layer: 'bottom' }))
    )

    assert.equal(part.side, 'B.Cu')
    assert.deepEqual(part.at, [10, -5, 30])
    assert.deepEqual(part.pads[0].copper, [12, -6])
    assert.equal(part.pads[0].angle, 30)
    assert.deepEqual(part.pads[0].layers, ['B.Cu', 'B.Mask', 'B.Paste'])
})

test('rows of Altium files count y downward and angles clockwise', () => {
    const [part] = FakeKicadBoard.parts(boardOf(rowsBy('Altium Designer')))

    assert.deepEqual(part.at, [10, 5, 330])
    assert.deepEqual(part.pads[0].copper, [12, 6])
    assert.deepEqual(part.pads[0].size, [1, 2])
    assert.equal(part.pads[0].angle, 60)
})

test('surface pads of bottom parts of Altium files lie on the bottom', () => {
    const rows = rowsBy('Altium Designer', { layer: 'bottom' }).map((row) =>
        row.type === 'pcb_smtpad' ? { ...row, layer: 'top' } : row
    )
    const [part] = FakeKicadBoard.parts(boardOf(rows))

    assert.equal(part.side, 'B.Cu')
    assert.deepEqual(part.at, [10, 5, 330])
    assert.deepEqual(part.pads[0].layers, ['B.Cu', 'B.Mask', 'B.Paste'])
})

test('pads of Altium files stay on the side that the rows state', () => {
    const rows = rowsBy('Altium Designer', { layer: 'bottom' })
    const pad = rows.find(({ type }) => type === 'pcb_smtpad')
    const other = { ...pad, pcb_smtpad_id: 'pad2', x: 8, layer: 'top' }
    const [part] = FakeKicadBoard.parts(boardOf([...rows, other]))

    assert.deepEqual(
        part.pads.map(({ layers }) => layers[0]),
        ['B.Cu', 'F.Cu']
    )
})

test('a pad takes its number from its pin and runs only without one', () => {
    const numberOf = (port) => {
        const rows = rowsBy('Altium Designer').map((row) => {
            if (row.type !== 'pcb_smtpad') return row
            const { port_hints: names, ...pad } = row
            return { ...pad, ...(port ? { pcb_port_id: 'pp' } : {}) }
        })
        const pin = [
            { type: 'source_port', source_port_id: 'sp', name: 'Pad 5' },
            { type: 'pcb_port', pcb_port_id: 'pp', source_port_id: 'sp' }
        ]
        Object.assign(pin[0], port)
        const [part] = FakeKicadBoard.parts(
            boardOf(port ? [...rows, ...pin] : rows)
        )
        return part.pads[0].number
    }

    assert.equal(numberOf({}), '')
    assert.equal(numberOf({ port_hints: ['A1'] }), 'A1')
    assert.equal(numberOf({ pin_number: 7 }), '7')
    assert.equal(numberOf(null), '1')
})

test('pads of a part that nothing describes stay on the board', () => {
    const rows = rowsBy('Altium Designer').filter(
        ({ type }) => !/_component$/u.test(type)
    )
    const [part] = FakeKicadBoard.parts(boardOf(rows))

    assert.deepEqual(part.at, [12, 6, 0])
    assert.deepEqual(part.pads[0].copper, [12, 6])
})

test('a via that two rows describe is drilled once and has the known net', () => {
    const board = SExpressionParser.parse(
        boardOf([
            { type: 'source_net', source_net_id: 'net', name: 'A' },
            {
                type: 'pcb_via',
                pcb_via_id: 'v1',
                x: 3,
                y: 4,
                outer_diameter: 0.6,
                hole_diameter: 0.3,
                layers: ['bottom', 'top']
            },
            {
                type: 'pcb_trace',
                pcb_trace_id: 't1',
                source_net_id: 'net',
                route: [
                    {
                        route_type: 'via',
                        x: 3,
                        y: 4,
                        from_layer: 'top',
                        to_layer: 'bottom',
                        outer_diameter: 0.6,
                        hole_diameter: 0.3
                    }
                ]
            }
        ])
    )
    const vias = children(board, 'via')
    const names = new Map(
        children(board, 'net').map((node) => [Number(node[1]), node[2]])
    )

    assert.equal(vias.length, 1)
    assert.equal(names.get(Number(child(vias[0], 'net')[1])), 'A')
})

test('a board with an odd number of copper layers gets a stack that KiCad opens', () => {
    const rows = rowsBy('')
    rows[1].num_layers = 3
    const layers = child(SExpressionParser.parse(boardOf(rows)), 'layers')
    const copper = layers
        .slice(1)
        .map((layer) => String(layer[1]))
        .filter((name) => name.endsWith('.Cu'))

    assert.deepEqual(copper, ['F.Cu', 'In1.Cu', 'In2.Cu', 'B.Cu'])
})
