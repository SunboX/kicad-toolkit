// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { KicadParser, KicadPcbParser } from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

test('properties without a place are values and no drawn texts', () => {
    const { texts } = KicadPcbParser.parse(
        FakeKicadBoard.withNodes(`(footprint "Made:P" (layer "F.Cu") (at 5 5)
            (property "Maker" "NOBODY")
            (fp_text reference "U1" (at 0 -2) (layer "F.SilkS")
                (effects (font (size 1 1) (thickness 0.1))))
            (fp_text value "MADE" (at 0 2) (layer "F.Fab")
                (effects (font (size 1 1) (thickness 0.1)))))`)
    )

    assert.deepEqual(
        texts.map((text) => [text.propertyName, text.value, text.visible]),
        [
            ['Maker', 'NOBODY', false],
            ['Reference', 'U1', true],
            ['Value', 'MADE', true]
        ]
    )
})

test('texts state their height before their width', () => {
    const { texts } = KicadPcbParser.parse(
        FakeKicadBoard.withNodes(`(gr_text "WIDE" (at 5 5) (layer "F.SilkS")
            (effects (font (size 1 2) (thickness 0.1))))`)
    )

    assert.equal(texts[0].sizeX, 2)
    assert.equal(texts[0].sizeY, 1)
})

test('arcs of older files start at their center and turn by an angle', () => {
    const rows = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(
            FakeKicadBoard.withNodes(
                '(gr_arc (start 10 10) (end 15 10) (angle 90) (layer "F.SilkS") (width 0.2))'
            )
        )
    )
    const arc = rows.find((row) => row.shape === 'arc')
    const [first, last] = [arc.route[0], arc.route.at(-1)]
    const near = (point, x, y) => Math.hypot(point.x - x, point.y - y) < 0.01

    // Clockwise on the screen: from the right of the center to below it.
    assert.ok(near(first, 15, 10) || near(last, 15, 10))
    assert.ok(near(first, 10, 15) || near(last, 10, 15))
    assert.ok(
        arc.route.every(
            ({ x, y }) =>
                x > 9.99 && y > 9.99 && Math.hypot(x - 10, y - 10) > 4.9
        )
    )
})

test('copper layers with names of their own keep their place in the stack', () => {
    const rows = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(`(kicad_pcb (version 4) (host made 1)
            (layers (0 Front signal) (31 Back signal) (44 Edge.Cuts user))
            (net 0 "") (net 1 A)
            (segment (start 1 1) (end 4 1) (width 0.2) (layer Back) (net 1)))`)
    )
    const trace = rows.find((row) => row.type === 'pcb_trace')

    assert.deepEqual(
        trace.route.map(({ layer }) => layer),
        ['bottom', 'bottom']
    )
})
