// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import {
    CircuitJsonConformanceChecker,
    KicadParser
} from '../../src/legacy-parser.mjs'

const { child, children } = SExpressionTree
const STROKE = '(stroke (width 0.2) (type solid))'
const NO_STROKE = '(stroke (width 0) (type solid))'
const SHAPES = {
    line: `(gr_line (start 1 2) (end 5 2) ${STROKE}`,
    arc: `(gr_arc (start 1 5) (mid 3 3) (end 5 5) ${STROKE}`,
    curve: `(gr_curve (pts (xy 1 6) (xy 2 8) (xy 4 4) (xy 5 6)) ${STROKE}`,
    circle: `(gr_circle (center 8 3) (end 9 3) ${STROKE} (fill no)`,
    disc: `(gr_circle (center 8 6) (end 9 6) ${STROKE} (fill yes)`,
    frame: `(gr_rect (start 11 2) (end 14 4) ${STROKE} (fill no)`,
    plate: `(gr_rect (start 11 5) (end 14 7) ${NO_STROKE} (fill yes)`,
    outlined: `(gr_poly (pts (xy 16 2) (xy 18 2) (xy 18 4)) ${STROKE} (fill yes)`
}

/**
 * Parses a made-up board of four layers.
 * @param {string[]} drawings Drawings of the board.
 * @returns {object[]}
 */
function parse(drawings) {
    const bytes = new TextEncoder().encode(`(kicad_pcb (version 20240108)
        (layers (0 "F.Cu" signal) (1 "In1.Cu" signal) (2 "In2.Cu" signal)
            (31 "B.Cu" signal))
        (net 0 "") (net 1 "FAKE-A")
        ${drawings.join('\n')})`)
    return KicadParser.parseArrayBuffer('fake.kicad_pcb', bytes.buffer)
}

/**
 * Puts a made-up shape on a layer.
 * @param {keyof typeof SHAPES} name Name of the shape.
 * @param {string} [layer] KiCad layer.
 * @param {string} [tail] Further nodes.
 * @returns {string}
 */
function on(name, layer = 'F.Cu', tail = '') {
    return `${SHAPES[name]} (layer "${layer}")${tail})`
}

/**
 * Returns the rows of traces and copper pours.
 * @param {object[]} model Rows.
 * @returns {object[]}
 */
function copperOf(model) {
    return model.filter((row) =>
        ['pcb_trace', 'pcb_copper_pour'].includes(row.type)
    )
}

/**
 * Exports rows as a KiCad board.
 * @param {object[]} model Rows.
 * @returns {Array}
 */
function boardOf(model) {
    const { entries } = CircuitJsonKicadProjectExporter.export(model)
    return SExpressionParser.parse(
        new TextDecoder().decode(
            entries.find(({ path }) => path.endsWith('.kicad_pcb')).bytes
        )
    )
}

/** Verifies every kind of shape on both outer layers and an inner one. */
test('shapes that a board draws on copper are traces and copper pours', () => {
    for (const [layer, side] of [
        ['F.Cu', 'top'],
        ['B.Cu', 'bottom'],
        ['In1.Cu', 'inner1']
    ]) {
        const model = parse(Object.keys(SHAPES).map((name) => on(name, layer)))
        const rows = copperOf(model)

        assert.deepEqual(
            rows.map((row) => [row.source_type, row.type, row.shape]),
            [
                ['gr_line', 'pcb_trace', undefined],
                ['gr_arc', 'pcb_trace', 'arc'],
                ['gr_curve', 'pcb_trace', undefined],
                ['gr_circle', 'pcb_trace', 'circle'],
                ['gr_circle', 'pcb_copper_pour', 'polygon'],
                ['gr_rect', 'pcb_trace', 'polygon'],
                ['gr_rect', 'pcb_copper_pour', 'polygon'],
                ['gr_poly', 'pcb_copper_pour', 'polygon'],
                ['gr_poly', 'pcb_trace', 'polygon']
            ]
        )
        for (const row of rows) {
            assert.equal(row.layer ?? row.route[0].layer, side)
            assert.equal('pcb_component_id' in row, false)
        }
        assert.deepEqual(
            rows[0].route.map(({ x, y, width }) => [x, y, width]),
            [
                [1, 2, 0.2],
                [5, 2, 0.2]
            ]
        )
        assert.equal(rows[4].radius, 1.1)
        assert.deepEqual(rows[6].points[0], { x: 11, y: 5 })
        assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
    }
})

/** Verifies that tracks do not get a second row as a drawing. */
test('tracks and arcs of a board keep their one row', () => {
    const model = parse([
        '(segment (start 1 1) (end 4 1) (width 0.2) (layer "F.Cu") (net 1))',
        '(arc (start 4 1) (mid 6 3) (end 4 5) (width 0.2) (layer "F.Cu") (net 1))'
    ])

    assert.equal(copperOf(model).length, 1)
})

/** Verifies the nets that KiCad gives drawings of a board. */
test('a shape on copper keeps its net', () => {
    const model = parse([
        on('line', 'F.Cu', ' (net 1)'),
        on('plate', 'F.Cu', ' (net 1)'),
        on('frame')
    ])
    const [line, plate, frame] = copperOf(model)
    const net = model.find((row) => row.type === 'source_net')
    const sources = model.filter((row) => row.type === 'source_trace')

    assert.deepEqual(
        sources.map((row) => [
            row.source_trace_id,
            row.connected_source_net_ids
        ]),
        [[line.source_trace_id, [net.source_net_id]]]
    )
    assert.equal(plate.source_net_id, net.source_net_id)
    assert.equal(plate.raw_net_name, 'FAKE-A')
    assert.equal('source_trace_id' in frame, false)
    assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)

    const board = boardOf(model)
    const nets = new Map(
        children(board, 'net').map(([, id, name]) => [Number(id), name])
    )
    const shapes = children(board)
        .filter((node) => child(node, 'layer')?.[1] === 'F.Cu')
        .map((node) => [
            node[0],
            Boolean(nets.get(Number(child(node, 'net')?.[1])))
        ])
    assert.deepEqual(shapes, [
        ['gr_line', true],
        ['gr_poly', true],
        ['gr_poly', false]
    ])
})

/** Verifies that the pieces of large round shapes stay close to them. */
test('large circles and arcs on copper stay round', () => {
    const [circle, arc] = copperOf(
        parse([
            `(gr_circle (center 60 60) (end 100 60) ${STROKE} (fill no)
                (layer "F.Cu"))`,
            `(gr_arc (start 20 60) (mid 60 20) (end 100 60) ${STROKE}
                (layer "F.Cu"))`
        ])
    )

    for (const { route } of [circle, arc]) {
        for (let index = 1; index < route.length; index += 1) {
            const [a, b] = [route[index - 1], route[index]]
            const middle = Math.hypot(
                (a.x + b.x) / 2 - 60,
                (a.y + b.y) / 2 - 60
            )
            assert.ok(Math.abs(middle - 40) < 0.011)
        }
    }
})

/** Verifies that KiCad gets the drawings back and no tracks or zones. */
test('a board file keeps the shapes that the board draws on copper', () => {
    for (const layer of ['F.Cu', 'B.Cu', 'In2.Cu']) {
        const board = boardOf(
            parse(
                Object.keys(SHAPES)
                    .filter((name) => name !== 'curve')
                    .map((name) => on(name, layer))
            )
        )
        const shapes = children(board).filter(
            (node) =>
                /^gr_/u.test(String(node[0])) &&
                child(node, 'layer')?.[1] === layer
        )

        assert.deepEqual(
            shapes
                .map((node) => [
                    node[0],
                    Number(child(child(node, 'stroke'), 'width')[1]),
                    child(node, 'fill')?.[1]
                ])
                .sort(),
            [
                ['gr_arc', 0.2, undefined],
                ['gr_circle', 0, 'solid'],
                ['gr_circle', 0.2, 'none'],
                ['gr_line', 0.2, undefined],
                ['gr_poly', 0, 'solid'],
                ['gr_poly', 0, 'solid'],
                ['gr_poly', 0.2, 'none'],
                ['gr_poly', 0.2, 'none']
            ]
        )
        assert.deepEqual(
            child(
                shapes.find(([name]) => name === 'gr_arc'),
                'mid'
            )
                .slice(1)
                .map(Number),
            [3, 3]
        )
        assert.equal(children(board, 'segment').length, 0)
        assert.equal(children(board, 'zone').length, 0)
    }
})
