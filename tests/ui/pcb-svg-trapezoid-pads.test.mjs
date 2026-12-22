// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    CircuitJsonModelAdapter,
    KicadParser,
    KicadPcbPadParser,
    PcbInteractionIndex,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

/**
 * Corners of a pad of 2.4 x 1.4 mm as `pcbnew` of KiCad 10 gives them, counted
 * from the place of the part.
 */
const CASES = [
    {
        name: 'the lower side is wider',
        delta: '0 0.4',
        corners: [
            [-1, -0.7],
            [1, -0.7],
            [1.4, 0.7],
            [-1.4, 0.7]
        ]
    },
    {
        name: 'the upper side is wider',
        delta: '0 -0.4',
        corners: [
            [-1.4, -0.7],
            [1.4, -0.7],
            [1, 0.7],
            [-1, 0.7]
        ]
    },
    {
        name: 'the left side is higher',
        delta: '0.6 0',
        corners: [
            [-1.2, -1],
            [1.2, -0.4],
            [1.2, 0.4],
            [-1.2, 1]
        ]
    },
    {
        name: 'the right side is higher',
        delta: '-0.6 0',
        corners: [
            [-1.2, -0.4],
            [1.2, -1],
            [1.2, 1],
            [-1.2, 0.4]
        ]
    },
    {
        name: 'a side without a length is a corner',
        delta: '0 2.4',
        corners: [
            [0, -0.7],
            [2.4, 0.7],
            [-2.4, 0.7]
        ]
    }
]

/** Parts and pads turned in different ways, on both sides. */
const PLACES = [
    { side: 'F', turn: 0, angle: 0 },
    { side: 'F', turn: 30, angle: 45 },
    { side: 'B', turn: 0, angle: 0 },
    { side: 'B', turn: 75, angle: 95 }
]

/**
 * Reads a made-up board with one part at 40, 30 and one trapezoid in it.
 * @param {{ delta: string, side?: string, turn?: number, angle?: number, drill?: string }} options Pad and place of the part.
 * @returns {object} Renderer model.
 */
function readBoard({ delta, side = 'F', turn = 0, angle = 0, drill }) {
    const layers = drill ? '"*.Cu" "*.Mask"' : `"${side}.Cu" "${side}.Mask"`
    const text = FakeKicadBoard.withNodes(`
        (footprint "Made:Trapezoid" (layer "${side}.Cu") (at 40 30 ${turn})
            (property "Reference" "U1" (at 0 -9) (layer "${side}.SilkS"))
            (pad "1" ${drill ? 'thru_hole' : 'smd'} trapezoid (at 0 0 ${angle})
                (size 2.4 1.4) (rect_delta ${delta})
                ${drill ? `(drill ${drill})` : ''}
                (layers ${layers}) (net 1 "A")))`)
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(text)
    )
}

/**
 * Turns corners against the clock, as KiCad does, and puts them on the board.
 * @param {number[][]} corners Corners.
 * @param {number} angle Angle in degrees.
 * @param {number[]} [at] Place on the board.
 * @returns {number[][]}
 */
function placed(corners, angle, at = [40, 30]) {
    const cosine = Math.cos((angle * Math.PI) / 180)
    const sine = Math.sin((angle * Math.PI) / 180)
    return corners.map(([x, y]) => [
        at[0] + x * cosine + y * sine,
        at[1] - x * sine + y * cosine
    ])
}

/**
 * Reads the corners of the drawn pad.
 * @param {object} model Renderer model.
 * @param {string} side Side of the part.
 * @returns {number[][]}
 */
function drawnCorners(model, side) {
    const markup = PcbSvgRenderer.render(model.pcb.kicadBoard, {
        side: side === 'B' ? 'back' : 'front'
    })
    const path = /<path class="pcb-pad"[^>]*>/u.exec(markup)?.[0] || ''
    const [angle, x, y] = /rotate\(([^)]*)\)/u
        .exec(path)[1]
        .split(' ')
        .map(Number)
    const corners = [
        .../ d="([^"]*)"/u.exec(path)[1].matchAll(/([-\d.]+) ([-\d.]+)/gu)
    ].map((match) => [Number(match[1]) - x, Number(match[2]) - y])
    // SVG turns with the clock.
    return placed(corners, -angle, [x, y])
}

/**
 * Checks that two outlines have the same corners, wherever they start.
 * @param {number[][]} found Found corners.
 * @param {number[][]} expected Expected corners.
 * @param {string} message Message.
 * @returns {void}
 */
function assertCorners(found, expected, message) {
    assert.equal(found.length, expected.length, message)
    for (const corner of expected) {
        const nearest = Math.min(
            ...found.map(([x, y]) => Math.hypot(x - corner[0], y - corner[1]))
        )
        assert.ok(nearest < 0.0005, `${message}: ${corner} in ${found}`)
    }
}

/**
 * Moves points towards their middle, or away from it.
 * @param {number[][]} corners Corners.
 * @param {number} factor Factor.
 * @returns {number[][]}
 */
function scaled(corners, factor) {
    const middle = [0, 1].map(
        (axis) =>
            corners.reduce((sum, corner) => sum + corner[axis], 0) /
            corners.length
    )
    return corners.map((corner) =>
        corner.map(
            (value, axis) => middle[axis] + (value - middle[axis]) * factor
        )
    )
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

for (const { name, delta, corners } of CASES) {
    test(`trapezoids are drawn, hit, and handed on as in KiCad: ${name}`, () => {
        for (const place of PLACES) {
            const message = `${delta} ${JSON.stringify(place)}`
            const expected = placed(corners, place.angle)
            const model = readBoard({ delta, ...place })
            const row = CircuitJsonModelAdapter.fromRendererModel(model).find(
                ({ type }) => type === 'pcb_smtpad'
            )

            assertCorners(drawnCorners(model, place.side), expected, message)
            assert.equal(row.shape, 'polygon', message)
            assertCorners(
                row.points.map(({ x, y }) => [x, y]),
                expected,
                message
            )
            for (const point of scaled(expected, 0.98)) {
                assert.equal(hits(model, point, place.side), true, message)
            }
            for (const point of scaled(expected, 1.02)) {
                assert.equal(hits(model, point, place.side), false, message)
            }
        }
    })
}

test('the bounds of a trapezoid reach to its wide side', () => {
    const [pad] = readBoard({ delta: '0 0.4' }).pcb.kicadBoard.pads
    const xs = KicadPcbPadParser.pointsForPad(pad).map(({ x }) => x)

    assert.ok(Math.abs(Math.min(...xs) - 38.6) < 1e-9)
    assert.ok(Math.abs(Math.max(...xs) - 41.4) < 1e-9)
})

test('drilled trapezoids keep their outline beside the hole and in exports', () => {
    const model = readBoard({
        delta: '0 0.4',
        angle: 90,
        drill: '0.5 (offset 0.3 0)'
    })
    // The offset turns with the pad: the copper lies above the hole.
    const expected = placed(CASES[0].corners, 90, [40, 29.7])
    const rows = CircuitJsonModelAdapter.fromRendererModel(model)
    const row = rows.find(({ type }) => type === 'pcb_plated_hole')

    assertCorners(drawnCorners(model, 'F'), expected, 'drawing')
    assert.equal(row.shape, 'hole_with_polygon_pad')

    const project = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made',
        basePath: 'made'
    })
    const { bytes } = project.entries.find(({ path }) =>
        path.endsWith('.kicad_pcb')
    )
    const [pad] = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        Uint8Array.from(Buffer.from(bytes)).buffer
    ).pcb.kicadBoard.pads
    const { points } = KicadPcbPadParser.geometryForPad(pad)
    assert.deepEqual([pad.x, pad.y], [40, 30])
    assertCorners(
        points.map(({ x, y }) => [x, y]),
        expected,
        'export'
    )
})

test('footprint files state the outline of trapezoids and of their paste', () => {
    const model = KicadParser.parseArrayBuffer(
        'Made.kicad_mod',
        FakeKicadBoard.bytes(`(footprint "Made" (version 20240108) (layer "F.Cu")
            (pad "1" smd trapezoid (at 40 30 90) (size 2.4 1.4)
                (rect_delta 0 0.4) (layers "F.Cu" "F.Mask"))
            (pad "" smd trapezoid (at 50 30) (size 2.4 1.4)
                (rect_delta 0 0.4) (layers "F.Paste")))`)
    )
    const rows = CircuitJsonModelAdapter.fromRendererModel(model)
    const pad = rows.find(({ type }) => type === 'pcb_smtpad')
    const paste = rows.find(({ type }) => type === 'pcb_solder_paste')
    const corners = ({ points }) => points.map(({ x, y }) => [x, y])

    assertCorners(corners(pad), placed(CASES[0].corners, 90), 'copper')
    assertCorners(
        corners(paste),
        placed(CASES[0].corners, 0, [50, 30]),
        'paste'
    )
})

test('pads of other shapes ignore a stated trapezoid', () => {
    const text = FakeKicadBoard.withNodes(`
        (footprint "Made:Plain" (layer "F.Cu") (at 40 30)
            (pad "1" smd rect (at 0 0) (size 2.4 1.4) (rect_delta 0 0.4)
                (layers "F.Cu") (net 1 "A")))`)
    const model = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(text)
    )
    const row = CircuitJsonModelAdapter.fromRendererModel(model).find(
        ({ type }) => type === 'pcb_smtpad'
    )

    assert.match(
        PcbSvgRenderer.render(model.pcb.kicadBoard, { side: 'front' }),
        /<rect class="pcb-pad"/u
    )
    assert.deepEqual([row.shape, row.width, row.height], ['rect', 2.4, 1.4])
})
