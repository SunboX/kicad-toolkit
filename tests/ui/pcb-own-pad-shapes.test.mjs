// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { PcbInteractionIndex, PcbSvgRenderer } from '../../src/extensions.mjs'
import { FakeOwnShapePad } from '../helpers/FakeOwnShapePad.mjs'

const AREA =
    '(gr_poly (pts (xy -1 -1.5) (xy 5 -1.5) (xy 5 2) (xy -1 2)) (width 0) (fill yes))'

/**
 * Draws a board and returns the group of its pad.
 * @param {string} shapes Shapes of the pad.
 * @param {object} [options] Options of the board.
 * @returns {string}
 */
function drawnPad(shapes, options) {
    return /<g class="pcb-pad pcb-pad--custom".*?<\/g>/u.exec(
        PcbSvgRenderer.render(FakeOwnShapePad.read(shapes, options))
    )[0]
}

test('lines of own pad shapes are drawn as wide as the file states', () => {
    for (const width of ['(width 2)', '(stroke (width 2) (type solid))']) {
        const pad = drawnPad(`(gr_line (start 0 0) (end 4 0) ${width})`)

        assert.match(
            pad,
            /<line class="pcb-pad-primitive pcb-pad-primitive--line"[^>]* stroke-width="2"/u
        )
        assert.match(pad, /^<g [^>]*stroke-linecap="round"/u)
        // Copper lines have the color of the pad, not of its border.
        assert.equal(
            /^<g [^>]*\sstroke="([^"]*)"/u.exec(pad)[1],
            /^<g [^>]*\sfill="([^"]*)"/u.exec(pad)[1]
        )
    }
})

test('the anchor of a pad with own shapes is drawn below them', () => {
    const line = '(gr_line (start 0 0) (end 4 0) (width 0.2))'

    assert.match(
        drawnPad(line, { size: '0.6 0.4' }),
        /^<g [^>]*><rect class="[^"]*--anchor" x="-0\.3" y="-0\.2" width="0\.6" height="0\.4"[^>]*\/><line/u
    )
    assert.match(
        drawnPad(line, { size: '0.6 0.4', anchor: 'circle' }),
        /^<g [^>]*><circle class="[^"]*--anchor" cx="0" cy="0" r="0\.3"[^>]*\/><line/u
    )
})

test('shapes without a line of their own have the thin border of plain pads', () => {
    const border = 'vector-effect="non-scaling-stroke"'
    const line = '(gr_line (start 0 0) (end 4 0) (width 0.2))'
    const area =
        '(gr_poly (pts (xy 1 0) (xy 3 0) (xy 3 1)) (width 0) (fill yes))'
    const shapes = [
        ...drawnPad(line + area).matchAll(/<(?:line|path|rect) [^>]*>/gu)
    ].map(([shape]) => shape)

    // Groups do not pass this property on to their shapes, and a border that
    // scales would widen the copper.
    assert.equal(shapes.length, 3)
    for (const shape of shapes) {
        assert.equal(
            shape.includes(border),
            !shape.includes('stroke-width='),
            shape
        )
    }
    assert.match(
        drawnPad(line, { anchor: 'circle' }),
        /<circle class="[^"]*--anchor"[^>]* vector-effect="non-scaling-stroke"/u
    )
})

test('an anchor below an area of its pad is not drawn a second time', () => {
    assert.doesNotMatch(drawnPad(AREA, { size: '0.6 0.4' }), /--anchor/u)
    assert.match(drawnPad(AREA, { size: '4 0.4' }), /--anchor/u)
})

test('marks for spokes and numbers of a pad are not drawn', () => {
    const pad = drawnPad(`
        (gr_vector (start 0 0) (end 4 0) (width 1))
        (gr_bbox (start 0 0) (end 4 1))`)

    assert.doesNotMatch(pad, /--line|--polygon/u)
})

test('clicks meet the whole area of a pad with own shapes', () => {
    const board = FakeOwnShapePad.read(AREA)

    assert.deepEqual(
        FakeOwnShapePad.hits(board, [
            [0, 0],
            [1.1, -0.1],
            [4.9, 1.9],
            [-0.9, -1.4],
            [5.1, 0],
            [0, 2.1]
        ]),
        [true, true, true, true, false, false]
    )
})

test('clicks meet lines, rings, and arcs of a pad as wide as they are', () => {
    const line = FakeOwnShapePad.read(
        '(gr_line (start 0 0) (end 4 0) (width 2))'
    )
    const ring = FakeOwnShapePad.read(
        '(gr_circle (center 2 0) (end 3 0) (width 0.2) (fill none))'
    )
    const arc = FakeOwnShapePad.read(
        '(gr_arc (start 1 0) (mid 2 -1) (end 3 0) (width 0.4))'
    )

    assert.deepEqual(
        FakeOwnShapePad.hits(line, [
            [2, 0.95],
            [4.9, 0],
            [2, 1.05],
            [4.9, 0.9]
        ]),
        [true, true, false, false]
    )
    assert.deepEqual(
        FakeOwnShapePad.hits(ring, [
            [3.05, 0],
            [2, -1],
            [2, 0]
        ]),
        [true, true, false]
    )
    assert.deepEqual(
        FakeOwnShapePad.hits(arc, [
            [2, -1.15],
            [2, 1],
            [2, 0]
        ]),
        [true, false, false]
    )
})

test('clicks follow the turn and the side of a pad with own shapes', () => {
    const turned = FakeOwnShapePad.read(AREA, { angle: 90, turn: 90 })
    // A quarter turn counter-clockwise takes x up, to a lower y.
    assert.deepEqual(
        FakeOwnShapePad.hits(turned, [
            [0, -4.9],
            [1.9, 0.9],
            [4.9, 0],
            [0, 1.1]
        ]),
        [true, true, false, false]
    )

    const back = FakeOwnShapePad.read(AREA, { side: 'B', angle: 270, turn: 90 })
    const places = [
        [0, 4.9],
        [-1.9, -0.9],
        [0, -4.9]
    ]
    assert.deepEqual(FakeOwnShapePad.hits(back, places, 'back'), [
        true,
        true,
        false
    ])
    assert.deepEqual(FakeOwnShapePad.hits(back, places, 'front'), [
        false,
        false,
        false
    ])
})

test('the bounds of a part surround its pads with own shapes', () => {
    const board = FakeOwnShapePad.read(AREA)
    const part = PcbInteractionIndex.build(board).find(
        ({ type }) => type === 'component'
    )

    assert.ok(part.bounds.minX <= 39 && part.bounds.maxX >= 45)
    assert.ok(part.bounds.maxY >= 32)
})
