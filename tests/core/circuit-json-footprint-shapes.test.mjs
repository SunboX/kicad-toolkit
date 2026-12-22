// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadModExporter,
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree,
    SelectedPartKicadExportAdapter
} from '../../src/extensions.mjs'

const { child, children } = SExpressionTree

/** A made-up part without any pads and drawings. */
const PART = [
    {
        type: 'source_component',
        source_component_id: 'source',
        ftype: 'simple_chip',
        name: 'U1'
    },
    {
        type: 'pcb_component',
        pcb_component_id: 'part',
        source_component_id: 'source',
        center: { x: 5, y: 5 },
        layer: 'top',
        rotation: 0,
        width: 2,
        height: 2
    }
]

/**
 * Exports the made-up part with further rows as a footprint file.
 * @param {...object} rows Rows, which belong to the part.
 * @returns {Array} Tree of the file.
 */
function footprintWith(...rows) {
    const { entry } = CircuitJsonKicadModExporter.export([
        ...PART,
        ...rows.map((row) => ({ pcb_component_id: 'part', ...row }))
    ])
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/**
 * Exports rows as a board file.
 * @param {...object} rows Rows of the board besides the made-up part.
 * @returns {Array} Tree of the file.
 */
function boardWith(...rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export([
        ...PART,
        ...rows
    ])
    const board = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    return SExpressionParser.parse(new TextDecoder().decode(board.bytes))
}

/**
 * Reads the numbers of a child node.
 * @param {Array} node Node.
 * @param {string} name Name of the child.
 * @returns {number[]}
 */
function numbers(node, name) {
    return child(node, name)
        .slice(1)
        .filter((value) => value !== 'oval')
        .map(Number)
}

/**
 * Reads the width of the line of a drawing.
 * @param {Array} node Drawing node.
 * @returns {number}
 */
function lineWidth(node) {
    return numbers(child(node, 'stroke'), 'width')[0]
}

/**
 * Verifies holes without copper. KiCad opens no file with a pad of the size
 * zero, nor the library around it.
 */
test('holes whose copper has no size get the size of the hole', () => {
    const hole = { type: 'pcb_plated_hole', x: 5, y: 5, hole_diameter: 1.2 }
    const pads = children(
        footprintWith(
            { ...hole, shape: 'circle', outer_diameter: 0 },
            {
                ...hole,
                shape: 'circular_hole_with_rect_pad',
                rect_pad_width: 0,
                rect_pad_height: 2
            },
            {
                ...hole,
                shape: 'pill',
                outer_width: 0,
                outer_height: 0,
                hole_width: 2,
                hole_height: 1,
                hole_offset_x: 0.5
            }
        ),
        'pad'
    )

    assert.deepEqual(
        pads.map((pad) => [pad[2], pad[3], ...numbers(pad, 'size')]),
        [
            ['thru_hole', 'circle', 1.2, 1.2],
            ['thru_hole', 'circle', 1.2, 1.2],
            ['thru_hole', 'oval', 2, 1]
        ]
    )
    assert.equal(child(child(pads[2], 'drill'), 'offset'), undefined)
})

/**
 * Verifies that nothing is written for pads that are nothing.
 */
test('pads without copper and hole are left out', () => {
    const pad = { type: 'pcb_smtpad', shape: 'rect', x: 5, y: 5, layer: 'top' }
    const empty = [
        { ...pad, width: 0, height: 1 },
        { ...pad, shape: 'circle', radius: 0 },
        { type: 'pcb_hole', hole_shape: 'circle', hole_diameter: 0, x: 5, y: 5 }
    ]
    const kept = { ...pad, width: 1, height: 2 }

    assert.equal(children(footprintWith(...empty, kept), 'pad').length, 1)
    // A pad without a part becomes a footprint of its own.
    assert.equal(children(boardWith(...empty, kept), 'footprint').length, 2)
})

/**
 * Verifies the same rule for parts that are no CircuitJSON.
 */
test('native parts have no pads of the size zero', () => {
    const pad = { designator: '1', x: 0, y: 0, width: 0, height: 0 }
    const { footprint } = SelectedPartKicadExportAdapter.adapt(
        {
            designator: 'U1',
            footprint: {
                name: 'Made_Up',
                component: { x: 0, y: 0 },
                pads: [{ ...pad, holeDiameter: 100, shape: 'rect' }, pad]
            }
        },
        'Made_Up'
    )
    const pads = children(footprint.rawNode, 'pad')

    assert.equal(pads.length, 1)
    assert.equal(pads[0][3], 'circle')
    assert.deepEqual(numbers(pads[0], 'size'), [2.54, 2.54])
})

/**
 * Verifies round shapes, which CircuitJSON has no type for on all layers.
 */
test('rectangles with round ends become circles and lines', () => {
    const area = {
        type: 'pcb_fabrication_note_rect',
        center: { x: 6, y: 5 },
        layer: 'top',
        width: 1,
        height: 1,
        corner_radius: 0.5,
        fill: true,
        stroke_width: 0
    }
    const footprint = footprintWith(
        area,
        { ...area, width: 3, ccw_rotation: 90 },
        {
            type: 'pcb_silkscreen_pill',
            center: { x: 5, y: 5 },
            layer: 'top',
            width: 1,
            height: 4
        }
    )
    const [circle] = children(footprint, 'fp_circle')
    const [turned, pill] = children(footprint, 'fp_line')

    assert.equal(children(footprint, 'fp_rect').length, 0)
    assert.deepEqual(numbers(circle, 'center'), [1, 0])
    assert.deepEqual(numbers(circle, 'end'), [1.5, 0])
    assert.equal(child(circle, 'fill')[1], 'solid')
    assert.equal(lineWidth(circle), 0)
    assert.deepEqual(
        [numbers(turned, 'start'), numbers(turned, 'end'), lineWidth(turned)],
        [[1, 1], [1, -1], 1]
    )
    assert.deepEqual(
        [numbers(pill, 'start'), numbers(pill, 'end'), lineWidth(pill)],
        [[0, 1.5], [0, -1.5], 1]
    )
    assert.equal(child(pill, 'layer')[1], 'F.SilkS')
})

/**
 * Verifies rectangles whose corners are round only.
 */
test('rectangles with round corners keep them', () => {
    const area = {
        type: 'pcb_silkscreen_rect',
        center: { x: 5, y: 5 },
        layer: 'top',
        width: 4,
        height: 2,
        corner_radius: 0.5,
        is_filled: true
    }
    const [part] = children(footprintWith(area), 'fp_poly')
    const [board] = children(boardWith(area), 'gr_poly')

    for (const [shape, x, y] of [
        [part, 0, 0],
        [board, 5, -5]
    ]) {
        const corners = children(child(shape, 'pts'), 'arc')
        assert.equal(corners.length, 4)
        assert.deepEqual(numbers(corners[0], 'start'), [x + 2, y - 0.5])
        assert.deepEqual(numbers(corners[0], 'end'), [x + 1.5, y - 1])
        assert.equal(child(shape, 'fill')[1], 'solid')
        assert.equal(lineWidth(shape), 0)
    }
})

/**
 * Verifies the field with which CircuitJSON states filled shapes.
 */
test('shapes that state is_filled are filled', () => {
    const circle = {
        type: 'pcb_silkscreen_circle',
        center: { x: 5, y: 5 },
        layer: 'top',
        radius: 1,
        stroke_width: 0.2
    }
    const circles = children(
        footprintWith(
            { ...circle, is_filled: true },
            { ...circle, is_filled: true, has_stroke: true },
            { ...circle, is_filled: false },
            circle
        ),
        'fp_circle'
    )

    assert.deepEqual(
        circles.map((node) => [child(node, 'fill')[1], lineWidth(node)]),
        [
            ['solid', 0],
            ['solid', 0.2],
            ['none', 0.2],
            ['none', 0.2]
        ]
    )
})

/**
 * Verifies user layers that KiCad has since version 9. Boards for KiCad 8 do
 * not list them, as it would not open such a board.
 */
test('drawings stay on the user layers from 10 on', () => {
    const line = {
        type: 'pcb_fabrication_note_path',
        layer: 'top',
        route: [
            { x: 4, y: 5 },
            { x: 6, y: 5 }
        ],
        stroke_width: 0.1
    }
    const late = { ...line, source_layer: 'User.12' }
    const early = { ...line, source_layer: 'User.3' }
    const listed = (board) =>
        child(board, 'layers')
            .slice(1)
            .map(([, name]) => name)
            .filter((name) => name.startsWith('User.'))
    const board = boardWith(late, early)
    const older = boardWith(early)

    assert.deepEqual(
        children(footprintWith(late, early), 'fp_line').map(
            (node) => child(node, 'layer')[1]
        ),
        ['User.12', 'User.3']
    )
    assert.equal(listed(board).length, 10)
    assert.equal(listed(board).at(-1), 'User.12')
    assert.equal(listed(older).length, 9)
    assert.equal(Number(child(board, 'version')[1]), 20241229)
    assert.equal(Number(child(older, 'version')[1]), 20240108)
})

/**
 * Verifies the traces of a part. A library has no nets, and a board has traces.
 */
test('traces of a part are lines of its footprint', () => {
    const trace = {
        type: 'pcb_trace',
        pcb_trace_id: 'trace',
        pcb_component_id: 'part',
        route: [
            { x: 4, y: 5 },
            { x: 6, y: 5 },
            { x: 6, y: 7 }
        ].map((point) => ({
            route_type: 'wire',
            ...point,
            width: 0.3,
            layer: 'bottom'
        }))
    }
    const lines = children(footprintWith(trace), 'fp_line')
    const board = boardWith(trace)

    assert.deepEqual(
        lines.map((node) => [
            ...numbers(node, 'start'),
            ...numbers(node, 'end'),
            lineWidth(node),
            child(node, 'layer')[1]
        ]),
        [
            [-1, 0, 1, 0, 0.3, 'B.Cu'],
            [1, 0, 1, -2, 0.3, 'B.Cu']
        ]
    )
    assert.equal(new Set(lines.map((node) => child(node, 'uuid')[1])).size, 2)
    assert.equal(children(board, 'segment').length, 2)
    assert.equal(children(children(board, 'footprint')[0], 'fp_line').length, 0)
})
