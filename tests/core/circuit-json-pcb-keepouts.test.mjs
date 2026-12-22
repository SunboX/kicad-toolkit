// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonConformanceChecker,
    CircuitJsonKicadModExporter,
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const { child, children } = SExpressionTree
const BOX = '(xy 10 20) (xy 16 20) (xy 16 24) (xy 10 24)'

/**
 * Writes one made-up rule area.
 * @param {{ layers?: string, targets?: string, points?: string, name?: string, id?: string }} [options] Nodes of the area.
 * @returns {string}
 */
function area(options = {}) {
    const {
        layers = '(layer "F.Cu")',
        targets = '(tracks not_allowed) (vias not_allowed) (pads not_allowed) (copperpour not_allowed) (footprints allowed)',
        points = BOX,
        name = '',
        id = '11112222-0000-0000-0000-000000000001'
    } = options
    return `(zone (net 0) (net_name "") ${layers} (uuid "${id}")
        ${name ? `(name "${name}")` : ''} (hatch edge 0.5)
        (connect_pads (clearance 0)) (min_thickness 0.25)
        (keepout ${targets}) (polygon (pts ${points})))`
}

/**
 * Reads a made-up board.
 * @param {string} nodes KiCad nodes.
 * @returns {object[]} CircuitJSON rows.
 */
function rowsOf(nodes) {
    return [
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes))
        )
    ]
}

/**
 * Lists the keepouts of a made-up board.
 * @param {string} nodes KiCad nodes.
 * @returns {object[]}
 */
function keepoutsOf(nodes) {
    return rowsOf(nodes).filter((row) => row.type === 'pcb_keepout')
}

/**
 * Exports rows and returns the KiCad board.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {Array}
 */
function boardOf(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/**
 * Lists the outline points of a zone node.
 * @param {Array} zone Zone node.
 * @returns {number[][]}
 */
function outline(zone) {
    return children(child(child(zone, 'polygon'), 'pts'), 'xy').map((node) =>
        FakeKicadBoard.numbers(node)
    )
}

test('a rectangular rule area is a keepout', () => {
    const rows = rowsOf(area({ name: 'Antenna' }))
    const [{ pcb_keepout_id: id, ...keepout }] = rows.filter(
        (row) => row.type === 'pcb_keepout'
    )

    assert.match(id, /_pcb_keepout_11112222_0000/u)
    assert.deepEqual(keepout, {
        type: 'pcb_keepout',
        name: 'Antenna',
        shape: 'rect',
        center: { x: 13, y: 22 },
        width: 6,
        height: 4,
        layers: ['top'],
        keepout_targets: {
            tracks: true,
            vias: true,
            pads: true,
            copperpour: true,
            footprints: false
        }
    })
    assert.deepEqual(CircuitJsonConformanceChecker.check(rows).diagnostics, [])
})

test('any other outline states its box and its points', () => {
    const [keepout] = keepoutsOf(
        area({ points: '(xy 10 20) (xy 16 20) (xy 10 24) (xy 10 20)' })
    )

    assert.equal(keepout.shape, 'rect')
    assert.equal(keepout.legacy_shape, 'polygon')
    assert.deepEqual(keepout.center, { x: 13, y: 22 })
    assert.deepEqual(keepout.points, [
        { x: 10, y: 20 },
        { x: 16, y: 20 },
        { x: 10, y: 24 }
    ])

    const [rounded] = keepoutsOf(
        area({
            points: '(xy 10 20) (arc (start 16 20) (mid 18 22) (end 16 24)) (xy 10 24)'
        })
    )
    assert.equal(rounded.center.x + rounded.width / 2, 18)
})

test('an outline of one closed arc is a circle', () => {
    const [keepout] = keepoutsOf(
        area({ points: '(arc (start 10 20) (mid 14 20) (end 10 20))' })
    )

    assert.ok(Math.abs(keepout.center.x - 12) < 0.02)
    assert.ok(Math.abs(keepout.center.y - 20) < 0.02)
    assert.ok(Math.abs(keepout.height - 4) < 0.05)
    assert.ok(keepout.points.length > 12)
})

test('words that a rule area leaves out have the values of KiCad', () => {
    // KiCad forbids tracks and vias there, and allows everything else.
    const [keepout] = keepoutsOf(area({ targets: '(copperpour allowed)' }))

    assert.deepEqual(keepout.keepout_targets, {
        tracks: true,
        vias: true,
        pads: false,
        copperpour: false,
        footprints: false
    })
})

test('a keepout lists every copper layer that it covers', () => {
    const layersOf = (layers) => keepoutsOf(area({ layers }))[0].layers

    assert.deepEqual(layersOf('(layers "F&B.Cu")'), ['top', 'bottom'])
    assert.deepEqual(layersOf('(layers "B.Cu" "In2.Cu" "F.Cu")'), [
        'top',
        'inner2',
        'bottom'
    ])
    assert.deepEqual(layersOf('(layers "*.Cu")'), ['top', 'bottom'])
    assert.deepEqual(
        keepoutsOf(area({ layers: '(layers "B.Cu" "F.SilkS")' }))[0]
            .source_layers,
        ['B.Cu', 'F.SilkS']
    )
    assert.deepEqual(keepoutsOf(area({ layers: '(layer "F.SilkS")' })), [])
})

test('a rule area that forbids nothing is no keepout', () => {
    const none = ['tracks', 'vias', 'pads', 'copperpour', 'footprints']
        .map((target) => `(${target} allowed)`)
        .join(' ')

    assert.deepEqual(keepoutsOf(area({ targets: none })), [])
})

test('a zone without fill claims no copper', () => {
    const rows = rowsOf(`(zone (net 1) (net_name "A") (layer "F.Cu")
        (uuid "33330000-0000-0000-0000-000000000001") (hatch edge 0.5)
        (connect_pads (clearance 0.2)) (min_thickness 0.25)
        (fill (thermal_gap 0.5) (thermal_bridge_width 0.5))
        (polygon (pts ${BOX})))`)

    assert.deepEqual(
        rows.filter(({ type }) =>
            ['pcb_copper_pour', 'pcb_keepout'].includes(type)
        ),
        []
    )
})

test('keepouts come back to KiCad as they were', () => {
    const board = boardOf(
        rowsOf(
            area({
                name: 'Coil',
                layers: '(layers "F.Cu" "B.Cu" "F.SilkS")',
                targets:
                    '(tracks allowed) (vias not_allowed) (pads allowed) (copperpour not_allowed) (footprints allowed)',
                points: '(xy 10 20) (xy 16 20) (xy 10 24)'
            })
        )
    )
    const [zone, ...others] = children(board, 'zone')

    assert.equal(others.length, 0)
    assert.equal(child(zone, 'name')[1], 'Coil')
    assert.deepEqual(child(zone, 'layers').slice(1), [
        'F.Cu',
        'B.Cu',
        'F.SilkS'
    ])
    assert.deepEqual(child(zone, 'keepout').slice(1), [
        ['tracks', 'allowed'],
        ['vias', 'not_allowed'],
        ['pads', 'allowed'],
        ['copperpour', 'not_allowed'],
        ['footprints', 'allowed']
    ])
    assert.deepEqual(outline(zone), [
        [10, 20],
        [16, 20],
        [10, 24]
    ])
})

test('the keepout of a part stays with its part', () => {
    const rows = rowsOf(`(footprint "Made:Coil" (layer "F.Cu") (at 40 30 90)
        (property "Reference" "L1" (at 0 -3) (layer "F.SilkS"))
        (pad "1" smd rect (at 0 0 90) (size 1 0.5) (layers "F.Cu"))
        ${area({ points: '(xy 41 30) (xy 45 30) (xy 45 32) (xy 41 32)' })})`)
    const keepout = rows.find((row) => row.type === 'pcb_keepout')
    const part = rows.find((row) => row.type === 'pcb_component')

    assert.equal(keepout.pcb_component_id, part.pcb_component_id)
    assert.deepEqual(keepout.center, { x: 43, y: 31 })

    // KiCad states the zones of a placed footprint in places of the board.
    const board = boardOf(rows)
    assert.equal(children(board, 'zone').length, 0)
    assert.deepEqual(outline(child(child(board, 'footprint'), 'zone')), [
        [41, 32],
        [45, 32],
        [45, 30],
        [41, 30]
    ])

    // In a library the footprint lies at the origin without a turn.
    const library = SExpressionParser.parse(
        CircuitJsonKicadModExporter.exportText(rows)
    )
    assert.deepEqual(
        outline(child(library, 'zone')).sort(
            (a, b) => a[0] - b[0] || a[1] - b[1]
        ),
        [
            [-2, 1],
            [-2, 5],
            [0, 1],
            [0, 5]
        ]
    )
})
