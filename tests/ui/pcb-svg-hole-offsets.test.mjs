// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadParser,
    KicadPcbPadParser,
    PcbInteractionIndex,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

/**
 * Reads a made-up board with one part at 40, 30 and one pad in it.
 * @param {{ side?: 'F' | 'B', turn?: number, angle?: number, type?: string, shape?: string, size?: string, drill?: string, rest?: string }} options Side and angle of the part, and the pad.
 * @returns {object}
 */
function readBoard(options) {
    const { side = 'F', turn = 0, angle = 0, type = 'thru_hole' } = options
    const { shape = 'rect', size = '3 1', drill, rest = '' } = options
    const layers = type === 'smd' ? `"${side}.Cu"` : '"*.Cu" "*.Mask"'
    const text = FakeKicadBoard.withNodes(`
        (footprint "Made:Beside" (layer "${side}.Cu") (at 40 30 ${turn})
            (property "Reference" "U1" (at 0 -9) (layer "${side}.SilkS"))
            (pad "1" ${type} ${shape} (at 0 0 ${angle}) (size ${size})
                (drill ${drill}) (layers ${layers}) (net 1 "A") ${rest}))`)
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(text)
    ).pcb.kicadBoard
}

/**
 * Finds the drawn element of a class.
 * @param {object} board Board.
 * @param {string} className Class.
 * @param {'front' | 'back'} [side] Side that is seen.
 * @returns {string}
 */
function drawn(board, className, side = 'front') {
    const pattern = new RegExp(`<\\w+ class="${className}[" ][^>]*>`, 'u')
    return pattern.exec(PcbSvgRenderer.render(board, { side }))?.[0] || ''
}

/**
 * Reads the middle of a drawn circle or rectangle, counted from the part.
 * @param {string} element Element.
 * @returns {number[]}
 */
function middle(element) {
    const read = (name) =>
        Number(new RegExp(` ${name}="([^"]*)"`, 'u').exec(element)?.[1])
    const at = element.startsWith('<circle')
        ? [read('cx'), read('cy')]
        : [read('x') + read('width') / 2, read('y') + read('height') / 2]
    return [at[0] - 40, at[1] - 30].map((value) => Number(value.toFixed(4)))
}

/**
 * Tells which places a click on the pad meets.
 * @param {object} board Board.
 * @param {[number, number][]} places Places, counted from the part.
 * @returns {boolean[]}
 */
function hits(board, places) {
    return places.map(([x, y]) =>
        PcbInteractionIndex.hitTest(
            board,
            { x: 40 + x, y: 30 + y },
            { side: 'front' }
        ).some(({ type }) => type === 'pad')
    )
}

test('the offset of a drill moves the copper and not the hole', () => {
    for (const shape of ['rect', 'oval', 'circle', 'roundrect']) {
        const board = readBoard({ shape, drill: '0.6 (offset 1 0.2)' })

        assert.deepEqual(middle(drawn(board, 'pcb-pad')), [1, 0.2], shape)
        assert.deepEqual(middle(drawn(board, 'pcb-pad-drill')), [0, 0], shape)
    }
})

test('the offset of a drill turns with its pad', () => {
    // KiCad counts angles against the clock, and y points down.
    const board = readBoard({
        turn: 30,
        angle: 90,
        drill: 'oval 0.9 0.5 (offset 1 0)'
    })
    const pad = drawn(board, 'pcb-pad')
    const hole = drawn(board, 'pcb-pad-drill')

    assert.deepEqual(middle(pad), [0, -1])
    assert.match(pad, /transform="rotate\(270 40 29\)"/u)
    assert.deepEqual(middle(hole), [0, 0])
    assert.match(hole, /transform="rotate\(270 40 30\)"/u)
})

test('clicks meet the copper beside the hole', () => {
    const board = readBoard({ drill: '0.6 (offset 1 0)' })
    assert.deepEqual(
        hits(board, [
            [2.4, 0],
            [-0.4, 0],
            [-0.6, 0],
            [-1.4, 0]
        ]),
        [true, true, false, false]
    )

    const turned = readBoard({ angle: 90, drill: '0.6 (offset 1 0)' })
    assert.deepEqual(
        hits(turned, [
            [0, -2.4],
            [0, 1.4]
        ]),
        [true, false]
    )
})

test('pads on the bottom and pads without a hole follow the offset too', () => {
    const bottom = readBoard({ side: 'B', drill: '0.6 (offset 1 0)' })
    assert.deepEqual(middle(drawn(bottom, 'pcb-pad', 'back')), [1, 0])
    assert.deepEqual(middle(drawn(bottom, 'pcb-pad-drill', 'back')), [0, 0])

    const flat = readBoard({ type: 'smd', drill: '(offset 1 0)' })
    assert.deepEqual(middle(drawn(flat, 'pcb-pad')), [1, 0])
    assert.equal(drawn(flat, 'pcb-pad-drill'), '')
})

test('own shapes and the size of a pad follow the offset', () => {
    const board = readBoard({
        shape: 'custom',
        size: '0.8 0.8',
        drill: '0.6 (offset 1 0)',
        rest: `(options (clearance outline) (anchor rect)) (primitives
            (gr_poly (pts (xy -1 -1) (xy 2 -1) (xy 2 1) (xy -1 1)) (width 0) (fill yes)))`
    })
    const xs = KicadPcbPadParser.pointsForPad(board.pads[0]).map(
        ({ x }) => x - 40
    )

    assert.match(
        drawn(board, 'pcb-pad'),
        /transform="translate\(41 30\) rotate\(0\)"/u
    )
    assert.deepEqual(middle(drawn(board, 'pcb-pad-drill')), [0, 0])
    assert.deepEqual([Math.min(...xs), Math.max(...xs)], [0, 3])
    assert.deepEqual(
        hits(board, [
            [2.9, 0.9],
            [-0.5, 0]
        ]),
        [true, false]
    )
})
