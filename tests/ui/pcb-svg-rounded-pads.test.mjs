// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonModelAdapter,
    Geometry,
    KicadParser,
    KicadPcbPadParser,
    PcbInteractionIndex,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

/**
 * Pads with the radius that `pcbnew` of KiCad 10 gives their corners.
 */
const CASES = [
    { name: 'wide', size: [2.4, 1.4], ratio: 0.25, radius: 0.35 },
    { name: 'tall', size: [1.4, 2.4], ratio: 0.25, radius: 0.35 },
    { name: 'hardly round', size: [2.4, 1.4], ratio: 0.1, radius: 0.14 },
    { name: 'fully round', size: [2.4, 1.4], ratio: 0.5, radius: 0.7 },
    { name: 'round and tall', size: [1.4, 2.4], ratio: 0.5, radius: 0.7 },
    { name: 'square', size: [1.8, 1.8], ratio: 0.4, radius: 0.72 },
    { name: 'no ratio stated', size: [2.4, 1.4], radius: 0.35 }
]

/** Parts and pads turned in different ways, on both sides. */
const PLACES = [
    { side: 'F', turn: 0, angle: 0 },
    { side: 'F', turn: 30, angle: 45 },
    { side: 'B', turn: 0, angle: 90 },
    { side: 'B', turn: 75, angle: 95 }
]

/**
 * Reads a made-up board with one part at 40, 30 and one pad in it.
 * @param {{ size: number[], ratio?: number, shape?: string, side?: string, turn?: number, angle?: number, drill?: string }} options Pad and place of the part.
 * @returns {object} Renderer model.
 */
function readBoard(options) {
    const { size, ratio, shape = 'roundrect', side = 'F', drill } = options
    const { turn = 0, angle = 0 } = options
    const layers = drill ? '"*.Cu" "*.Mask"' : `"${side}.Cu" "${side}.Mask"`
    const corners = ratio === undefined ? '' : `(roundrect_rratio ${ratio})`
    const text = FakeKicadBoard.withNodes(`
        (footprint "Made:Round" (layer "${side}.Cu") (at 40 30 ${turn})
            (property "Reference" "U1" (at 0 -9) (layer "${side}.SilkS"))
            (pad "1" ${drill ? 'thru_hole' : 'smd'} ${shape} (at 0 0 ${angle})
                (size ${size.join(' ')}) ${drill ? `(drill ${drill})` : ''}
                (layers ${layers}) ${corners} (net 1 "A")))`)
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(text)
    )
}

/**
 * Lists places just inside and just outside of all four round corners, at both
 * ends and in the middle of each curve.
 * @param {{ size: number[], radius: number }} pad Pad.
 * @param {number} angle Angle of the pad against the clock.
 * @param {number[]} [at] Middle of the copper.
 * @returns {{ inside: number[][], outside: number[][] }}
 */
function cornerPlaces({ size, radius }, angle, at = [40, 30]) {
    const cosine = Math.cos((angle * Math.PI) / 180)
    const sine = Math.sin((angle * Math.PI) / 180)
    const [inside, outside] = [-0.01, 0.01].map((distance) =>
        [-1, 1].flatMap((signX) =>
            [-1, 1].flatMap((signY) =>
                [20, 45, 70].map((degrees) => {
                    const turn = (degrees * Math.PI) / 180
                    const reach = radius + distance
                    const x =
                        signX * (size[0] / 2 - radius + reach * Math.cos(turn))
                    const y =
                        signY * (size[1] / 2 - radius + reach * Math.sin(turn))
                    return [
                        at[0] + x * cosine + y * sine,
                        at[1] - x * sine + y * cosine
                    ]
                })
            )
        )
    )
    return { inside, outside }
}

/**
 * Tells whether a click meets the pad.
 * @param {object} model Renderer model.
 * @param {number[]} point Place on the board.
 * @param {string} side Side of the part.
 * @returns {boolean}
 */
function hits(model, [x, y], side) {
    return PcbInteractionIndex.hitTest(
        model.pcb.kicadBoard,
        { x, y },
        { side: side === 'B' ? 'back' : 'front' }
    ).some(({ type }) => type === 'pad')
}

/**
 * Reads the size and the radii of the drawn pad.
 * @param {object} model Renderer model.
 * @param {string} side Side of the part.
 * @returns {{ width: number, height: number, rx: number, ry: number }}
 */
function drawnPad(model, side) {
    const markup = PcbSvgRenderer.render(model.pcb.kicadBoard, {
        side: side === 'B' ? 'back' : 'front'
    })
    const shape = /<rect class="pcb-pad"[^>]*>/u.exec(markup)?.[0] || ''
    return Object.fromEntries(
        ['width', 'height', 'rx', 'ry'].map((name) => [
            name,
            Number(new RegExp(` ${name}="([^"]*)"`, 'u').exec(shape)?.[1] || 0)
        ])
    )
}

/**
 * Checks that clicks follow the round corners of a pad.
 * @param {object} model Renderer model.
 * @param {{ inside: number[][], outside: number[][] }} places Places.
 * @param {string} side Side of the part.
 * @param {string} message Message.
 * @returns {void}
 */
function assertClicks(model, { inside, outside }, side, message) {
    for (const point of inside) {
        assert.equal(hits(model, point, side), true, `${message}: ${point}`)
    }
    for (const point of outside) {
        assert.equal(hits(model, point, side), false, `${message}: ${point}`)
    }
}

for (const pad of CASES) {
    test(`round corners are drawn and hit as in KiCad: ${pad.name}`, () => {
        const { radius } = pad
        const [width, height] = pad.size
        for (const place of PLACES) {
            const message = `${pad.name} ${JSON.stringify(place)}`
            const model = readBoard({ ...pad, ...place })

            assert.deepEqual(
                drawnPad(model, place.side),
                { width, height, rx: radius, ry: radius },
                message
            )
            assertClicks(
                model,
                cornerPlaces(pad, place.angle),
                place.side,
                message
            )
        }
    })
}

test('drilled pads have round corners beside a hole out of the middle', () => {
    const [pad] = CASES
    const model = readBoard({ ...pad, angle: 90, drill: '0.5 (offset 0.3 0)' })

    assert.equal(drawnPad(model, 'F').ry, pad.radius)
    // The offset turns with the pad: the copper lies above the hole.
    assertClicks(model, cornerPlaces(pad, 90, [40, 29.7]), 'F', 'drilled')
})

test('a corner takes no more than half of the shorter side', () => {
    const pad = { size: [2.4, 1.4], ratio: 0.7, radius: 0.7 }
    const model = readBoard(pad)

    assert.deepEqual(drawnPad(model, 'F'), {
        width: 2.4,
        height: 1.4,
        rx: 0.7,
        ry: 0.7
    })
    assertClicks(model, cornerPlaces(pad, 0), 'F', 'too round')
})

test('pads without round corners keep four sharp ones', () => {
    for (const form of [
        { size: [2.4, 1.4], ratio: 0 },
        { size: [2.4, 1.4], ratio: 0.25, shape: 'rect' }
    ]) {
        const model = readBoard(form)
        const [pad] = model.pcb.kicadBoard.pads

        assert.deepEqual(drawnPad(model, 'F'), {
            width: 2.4,
            height: 1.4,
            rx: 0,
            ry: 0
        })
        assert.equal(KicadPcbPadParser.geometryForPad(pad).points.length, 4)
        assert.equal(hits(model, [41.19, 30.69], 'F'), true)
    }
})

test('bounds of turned pads end at their round corners', () => {
    const model = readBoard({ size: [2.4, 1.4], ratio: 0.5, angle: 45 })
    const [{ bounds }] = model.pcb.kicadBoard.footprints
    // A pad with round ends reaches the ends of its middle line and its radius.
    const reach = 0.5 * Math.SQRT1_2 + 0.7

    assert.ok(Math.abs(bounds.maxX - 40 - reach) < 0.002, `${bounds.maxX}`)
    assert.ok(Math.abs(bounds.maxY - 30 - reach) < 0.002, `${bounds.maxY}`)
})

test('the clearance of round corners counts from their curve', () => {
    const [round] = readBoard({ size: [2.4, 1.4], ratio: 0.5 }).pcb.kicadBoard
        .pads
    const near = { ...round, x: round.x + 2.4, y: round.y + 1.4 }
    const middles = Math.hypot(1.4, 1.4)
    const clearance = (first, second) =>
        Geometry.clearanceBetweenGeometries(first, second).clearance
    const shape = KicadPcbPadParser.geometryForPad(round)

    // Both ends are half circles with a radius of 0.7 mm.
    assert.ok(
        Math.abs(
            clearance(shape, KicadPcbPadParser.geometryForPad(near)) -
                (middles - 1.4)
        ) < 0.00001
    )
    assert.ok(
        Math.abs(
            clearance(
                Geometry.segmentGeometry(
                    { x: 41.9, y: 31.4 },
                    { x: 45, y: 31.4 },
                    0.1
                ),
                shape
            ) -
                (middles - 0.8)
        ) < 0.00001
    )
})

test('rows keep rectangles with a radius', () => {
    for (const { drill, type, fields } of [
        {
            type: 'pcb_smtpad',
            fields: {
                shape: 'rect',
                width: 2.4,
                height: 1.4,
                corner_radius: 0.35
            }
        },
        {
            drill: '0.5',
            type: 'pcb_plated_hole',
            fields: {
                shape: 'circular_hole_with_rect_pad',
                rect_pad_width: 2.4,
                rect_pad_height: 1.4,
                rect_border_radius: 0.35
            }
        }
    ]) {
        const row = CircuitJsonModelAdapter.fromRendererModel(
            readBoard({ size: [2.4, 1.4], ratio: 0.25, drill })
        ).find((entry) => entry.type === type)

        assert.deepEqual(
            Object.fromEntries(
                Object.keys(fields).map((name) => [name, row[name]])
            ),
            fields
        )
        assert.equal(row.points ?? row.pad_outline, undefined)
    }
})
