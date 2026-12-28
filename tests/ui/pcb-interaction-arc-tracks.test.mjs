// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/legacy-parser.mjs'
import { PcbInteractionIndex } from '../../src/legacy-renderers.mjs'

/**
 * Reads a made-up board.
 * @param {string} content Tracks and drawings.
 * @returns {object}
 */
function readBoard(content) {
    return KicadParser.parseArrayBufferToRendererModel(
        'board.kicad_pcb',
        new TextEncoder().encode(
            `(kicad_pcb (version 20241229)
             (layers (0 "F.Cu" signal) (2 "B.Cu" signal))
             (net 0 "") (net 1 "BEND") ${content})`
        ).buffer
    )
}

/**
 * Writes a bent track around a center.
 * @param {number[]} center Center in millimeters.
 * @param {number} radius Radius in millimeters.
 * @param {number[]} angles Angles of start, middle, and end in degrees.
 * @param {string} [layer] Layer.
 * @returns {string}
 */
function arc(center, radius, angles, layer = 'F.Cu') {
    const points = angles.map((angle) => at(center, radius, angle))
    const places = ['start', 'mid', 'end'].map(
        (name, index) => `(${name} ${points[index].x} ${points[index].y})`
    )
    return `(arc ${places.join(' ')} (width 0.4) (layer "${layer}") (net 1))`
}

/**
 * Returns a point around a center.
 * @param {number[]} center Center.
 * @param {number} radius Distance.
 * @param {number} angle Angle in degrees.
 * @returns {{ x: number, y: number }}
 */
function at([x, y], radius, angle) {
    const turn = (angle * Math.PI) / 180
    return { x: x + radius * Math.cos(turn), y: y + radius * Math.sin(turn) }
}

/**
 * Returns the types and nets at a point.
 * @param {object} board Board.
 * @param {{ x: number, y: number }} point Point.
 * @param {object} [options] Options.
 * @returns {string[]}
 */
function hits(board, point, options = { side: 'front' }) {
    return PcbInteractionIndex.hitTest(board, point, options).map(
        ({ type, netName }) => `${type} ${netName}`
    )
}

for (const [name, angles] of [
    ['short', [20, 40, 60]],
    ['long', [10, 150, 290]],
    ['reversed', [200, 110, 20]]
]) {
    test(`a ${name} bent track is hit along its way and nowhere else`, () => {
        const center = [30, 30]
        const board = readBoard(arc(center, 10, angles))
        const [from, , to] = angles
        const beyond = Math.sign(to - from) * 5

        for (const share of [0, 0.1, 0.33, 0.5, 0.75, 1]) {
            const angle = from + (to - from) * share
            for (const offset of [-0.18, 0, 0.18]) {
                const place = at(center, 10 + offset, angle)
                assert.deepEqual(hits(board, place), ['track BEND'])
            }
            for (const offset of [-0.22, 0.22]) {
                const place = at(center, 10 + offset, angle)
                assert.deepEqual(hits(board, place), [])
                assert.equal(
                    hits(board, place, { side: 'front', tolerance: 0.05 })
                        .length,
                    1
                )
            }
        }
        for (const angle of [from - beyond, to + beyond]) {
            assert.deepEqual(hits(board, at(center, 10, angle)), [])
        }
        assert.deepEqual(hits(board, { x: 30, y: 30 }), [])
    })
}

test('bent tracks follow the side, the layers, and the switch for tracks', () => {
    const board = readBoard(arc([30, 30], 10, [0, 45, 90], 'B.Cu'))
    const place = at([30, 30], 10, 30)

    assert.deepEqual(hits(board, place), [])
    assert.deepEqual(hits(board, place, { side: 'back' }), ['track BEND'])
    for (const hidden of [
        { hiddenLayers: ['B.Cu'] },
        { hiddenObjects: ['tracks'] }
    ]) {
        assert.deepEqual(hits(board, place, { side: 'back', ...hidden }), [])
    }
})

test('straight and bent tracks have names of their own', () => {
    const items = PcbInteractionIndex.build(
        readBoard(`${arc([30, 30], 10, [0, 45, 90])}
            (segment (start 40 10) (end 40 30) (width 0.4) (layer "F.Cu") (net 1))`)
    )

    assert.deepEqual(
        items.map(({ id, label }) => [id, label]),
        [
            ['board:segment:0', 'Track 1'],
            ['board:arc:0', 'Track 2']
        ]
    )
})

test('an arc whose points lie on a line is hit like a straight track', () => {
    const board = readBoard(
        '(arc (start 10 10) (mid 15 10) (end 20 10) (width 0.4) (layer "F.Cu") (net 1))'
    )

    assert.deepEqual(hits(board, { x: 12, y: 10.1 }), ['track BEND'])
    assert.deepEqual(hits(board, { x: 12, y: 10.3 }), [])
})

test('an arc that is only drawn on copper is no track', () => {
    const board = readBoard(
        '(gr_arc (start 40 30) (mid 37.071 37.071) (end 30 40) (stroke (width 0.4) (type solid)) (layer "F.Cu"))'
    )

    assert.deepEqual(hits(board, { x: 37.071, y: 37.071 }), [])
})

test('items without bounds are compared by their geometry', () => {
    const [item] = PcbInteractionIndex.build(
        readBoard(arc([30, 30], 10, [0, 45, 90]))
    )
    const { bounds, ...bare } = item

    assert.ok(bounds.maxX > 40)
    for (const [angle, count] of [
        [45, 1],
        [200, 0]
    ]) {
        assert.equal(
            PcbInteractionIndex.hitTestItems([bare], at([30, 30], 10, angle), {
                side: 'front'
            }).length,
            count
        )
    }
})
