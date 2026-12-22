// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonDocument } from 'circuitjson-toolkit'

import {
    CircuitJsonKicadProjectExporter,
    KicadParser
} from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

/**
 * Reads a KiCad board into CircuitJSON rows.
 * @param {string} text KiCad board.
 * @returns {object[]}
 */
function rowsOf(text) {
    return [
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(text)
        )
    ]
}

/**
 * Reads a board with one part that holds the given pads.
 * @param {string} pads Pad nodes.
 * @param {number} [turn] Angle of the part.
 * @returns {object[]}
 */
function rowsWithPads(pads, turn = 0) {
    return rowsOf(
        FakeKicadBoard.withNodes(
            `(footprint "Made:P" (layer "F.Cu") (at 10 10 ${turn})
                (property "Reference" "U1" (at 0 0) (layer "F.SilkS")
                    (effects (font (size 1 1) (thickness 0.1))))
                ${pads})`
        )
    )
}

/**
 * Returns the rows of one type.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} type Row type.
 * @returns {object[]}
 */
function ofType(rows, type) {
    return rows.filter((row) => row.type === type)
}

test('the outline of a turned free pad on the top turns as KiCad draws it', () => {
    const [pad] = ofType(
        rowsWithPads(
            `(pad "1" smd custom (at 2 0 90) (size 0.2 0.2) (layers "F.Cu")
                (primitives (gr_poly (pts (xy -0.2 -0.2) (xy 1 -0.2) (xy -0.2 0.8)) (width 0) (fill yes))))`
        ),
        'pcb_smtpad'
    )

    // A quarter turn counter-clockwise brings the long side up, to a lower y.
    assert.deepEqual(pad.points, [
        { x: 11.8, y: 10.2 },
        { x: 11.8, y: 9 },
        { x: 12.8, y: 10.2 }
    ])
})

test('pads without a number get neither a number nor a port', () => {
    const rows = rowsWithPads(
        `(pad "7" smd rect (at -1 0) (size 1 1) (layers "F.Cu"))
         (pad "" smd rect (at 1 0) (size 1 1) (layers "F.Cu"))
         (pad "" thru_hole circle (at 3 0) (size 1 1) (drill 0.5) (layers "*.Cu"))`
    )
    const pads = rows.filter((row) =>
        /^pcb_(?:smtpad|plated_hole)$/u.test(row.type)
    )

    assert.deepEqual(
        ofType(rows, 'source_port').map((port) => port.pin_number),
        [7]
    )
    assert.deepEqual(
        pads.map((pad) => [Boolean(pad.pcb_port_id), pad.port_hints.at(-1)]),
        [
            [true, '7'],
            [false, undefined],
            [false, undefined]
        ]
    )
    assert.deepEqual(CircuitJsonDocument.validateModel(rows), [])
})

test('an opening in the paste mask is no copper pad', () => {
    const rows = rowsWithPads(
        `(pad "" smd roundrect (at 1 2 30) (size 0.8 0.4) (layers "F.Paste") (roundrect_rratio 0.25))
         (pad "" smd custom (at 4 0) (size 0.1 0.1) (layers "F.Paste")
            (primitives (gr_poly (pts (xy -0.2 -0.2) (xy 1 -0.2) (xy -0.2 1.8)) (width 0) (fill yes))))`
    )
    const [turned, free] = ofType(rows, 'pcb_solder_paste')

    assert.equal(ofType(rows, 'pcb_smtpad').length, 0)
    assert.equal(turned.shape, 'rotated_rect')
    assert.equal(turned.width, 0.8)
    assert.equal(turned.height, 0.4)
    assert.equal(turned.corner_radius, 0.1)
    assert.deepEqual([turned.x, turned.y, turned.layer], [11, 12, 'top'])
    assert.deepEqual(
        [free.shape, free.x, free.y, free.width, free.height],
        ['rect', 14.4, 10.8, 1.2, 2]
    )
    assert.deepEqual(free.points, [
        { x: 13.8, y: 9.8 },
        { x: 15, y: 9.8 },
        { x: 13.8, y: 11.8 }
    ])
    assert.deepEqual(CircuitJsonDocument.validateModel(rows), [])
})

test('paste over a pad that has none itself survives the way to KiCad', () => {
    const rows = rowsWithPads(
        `(pad "1" smd rect (at 0 0) (size 2 2) (layers "F.Cu" "F.Mask"))
         (pad "" smd rect (at 0 0) (size 1 1) (layers "F.Paste"))
         (pad "2" smd rect (at 4 0) (size 2 2) (layers "F.Cu" "F.Mask" "F.Paste"))`
    )
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const [part] = FakeKicadBoard.parts(
        new TextDecoder().decode(
            entries.find(({ path }) => path.endsWith('.kicad_pcb')).bytes
        )
    )

    assert.deepEqual(
        part.pads.map(({ number, size, layers }) => [number, size, layers]),
        [
            ['', [1, 1], ['F.Paste']],
            ['1', [2, 2], ['F.Cu', 'F.Mask']],
            ['2', [2, 2], ['F.Cu', 'F.Mask', 'F.Paste']]
        ]
    )
})

test('the copper of a drilled pad lies beside its hole in the frame of the pad', () => {
    const [hole] = ofType(
        rowsWithPads(
            '(pad "1" thru_hole rect (at 0 0 90) (size 2 1) (drill 0.6 (offset 0.5 0)) (layers "*.Cu"))',
            90
        ),
        'pcb_plated_hole'
    )

    assert.deepEqual([hole.x, hole.y], [10, 9.5])
    assert.equal(Math.abs(hole.hole_offset_x || 0), 0)
    assert.equal(hole.hole_offset_y, 0.5)
})

test('only pads that state round corners have them', () => {
    const pads = ofType(
        rowsWithPads(
            `(pad "1" smd rect (at 0 0) (size 2 1) (layers "F.Cu"))
             (pad "2" smd roundrect (at 4 0) (size 2 1) (layers "F.Cu") (roundrect_rratio 0.2))`
        ),
        'pcb_smtpad'
    )

    assert.deepEqual(
        pads.map((pad) => pad.corner_radius || 0),
        [0, 0.2]
    )
})
