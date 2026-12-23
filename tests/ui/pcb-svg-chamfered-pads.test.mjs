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
 * Pads of 2.4 x 1.4 mm. `area` is what `pcbnew` of KiCad 10 gives in square
 * millimeters, `inside` and `outside` are places beside the changed corners,
 * counted from the place of the pad.
 */
const CASES = [
    {
        name: 'one cut corner',
        form: '(roundrect_rratio 0) (chamfer_ratio 0.2) (chamfer top_left)',
        area: 3.3208,
        corners: [
            [-0.92, -0.7],
            [1.2, -0.7],
            [1.2, 0.7],
            [-1.2, 0.7],
            [-1.2, -0.42]
        ],
        inside: [
            [-1.04, -0.54],
            [1.18, -0.68],
            [1.18, 0.68],
            [-1.18, 0.68]
        ],
        outside: [[-1.08, -0.58]]
    },
    {
        name: 'all corners cut to the middle of the short side',
        form: '(roundrect_rratio 0) (chamfer_ratio 0.5) (chamfer top_left top_right bottom_left bottom_right)',
        area: 2.38,
        corners: [
            [-1.2, 0],
            [-0.5, -0.7],
            [0.5, -0.7],
            [1.2, 0],
            [0.5, 0.7],
            [-0.5, 0.7]
        ],
        inside: [
            [-1.18, 0],
            [1.18, 0],
            [0.84, 0.34]
        ],
        outside: [
            [-0.86, -0.36],
            [0.86, -0.36],
            [0.86, 0.36],
            [-0.86, 0.36]
        ]
    },
    {
        name: 'one cut corner beside round ones',
        form: '(roundrect_rratio 0.25) (chamfer_ratio 0.2) (chamfer top_left)',
        area: 3.2399,
        inside: [
            [-1.04, -0.54],
            [1.08, 0.58]
        ],
        outside: [
            [-1.08, -0.58],
            [1.12, -0.62],
            [1.12, 0.62],
            [-1.12, 0.62]
        ]
    },
    {
        name: 'cut corners across from each other, the others fully round',
        form: '(roundrect_rratio 0.5) (chamfer_ratio 0.5) (chamfer top_left bottom_right)',
        area: 2.657,
        inside: [
            [-0.84, -0.34],
            [0.98, -0.48],
            [-0.98, 0.48]
        ],
        outside: [
            [-0.86, -0.36],
            [0.86, 0.36],
            [1.02, -0.52],
            [-1.02, 0.52]
        ]
    },
    {
        name: 'ratios that are not stated',
        form: '(chamfer top_left)',
        area: 3.2399,
        inside: [[-1.04, -0.54]],
        outside: [
            [-1.08, -0.58],
            [1.12, 0.62]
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
 * Reads a made-up board with one part at 40, 30 and one pad in it.
 * @param {{ form: string, shape?: string, side?: string, turn?: number, angle?: number, drill?: string }} options Pad and place of the part.
 * @returns {object} Renderer model.
 */
function readBoard(options) {
    const { form, shape = 'roundrect', side = 'F', drill } = options
    const { turn = 0, angle = 0 } = options
    const layers = drill ? '"*.Cu" "*.Mask"' : `"${side}.Cu" "${side}.Mask"`
    const text = FakeKicadBoard.withNodes(`
        (footprint "Made:Cut" (layer "${side}.Cu") (at 40 30 ${turn})
            (property "Reference" "U1" (at 0 -9) (layer "${side}.SilkS"))
            (pad "1" ${drill ? 'thru_hole' : 'smd'} ${shape} (at 0 0 ${angle})
                (size 2.4 1.4) ${drill ? `(drill ${drill})` : ''}
                (layers ${layers}) ${form} (net 1 "A")))`)
    return readBytes('made.kicad_pcb', FakeKicadBoard.bytes(text))
}

/**
 * Reads a file.
 * @param {string} name Name of the file.
 * @param {ArrayBuffer} bytes Content.
 * @returns {object} Renderer model.
 */
function readBytes(name, bytes) {
    return KicadParser.parseArrayBuffer(name, bytes)
}

/**
 * Turns points against the clock, as KiCad does, and puts them on the board.
 * @param {number[][]} points Points.
 * @param {number} angle Angle in degrees.
 * @param {number[]} [at] Place on the board.
 * @returns {number[][]}
 */
function placed(points, angle, at = [40, 30]) {
    const cosine = Math.cos((angle * Math.PI) / 180)
    const sine = Math.sin((angle * Math.PI) / 180)
    return points.map(([x, y]) => [
        at[0] + x * cosine + y * sine,
        at[1] - x * sine + y * cosine
    ])
}

/**
 * Reads the outline of the drawn pad.
 * @param {object} model Renderer model.
 * @param {string} side Side of the part.
 * @returns {number[][]}
 */
function drawnOutline(model, side) {
    const markup = PcbSvgRenderer.render(model.pcb.kicadBoard, {
        side: side === 'B' ? 'back' : 'front'
    })
    const path = /<path class="pcb-pad"[^>]*>/u.exec(markup)?.[0] || ''
    const [angle, x, y] = /rotate\(([^)]*)\)/u
        .exec(path)[1]
        .split(' ')
        .map(Number)
    const points = [
        .../ d="([^"]*)"/u.exec(path)[1].matchAll(/([-\d.]+) ([-\d.]+)/gu)
    ].map((match) => [Number(match[1]) - x, Number(match[2]) - y])
    // SVG turns with the clock.
    return placed(points, -angle, [x, y])
}

/**
 * Finds the row of the pad.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} type Type of the row.
 * @returns {object}
 */
function rowOf(rows, type) {
    return rows.find((row) => row.type === type)
}

/**
 * Returns the size of an area.
 * @param {number[][]} points Outline.
 * @returns {number}
 */
function areaOf(points) {
    const sum = points.reduce((total, [x, y], index) => {
        const [nextX, nextY] = points[(index + 1) % points.length]
        return total + x * nextY - nextX * y
    }, 0)
    return Math.abs(sum) / 2
}

/**
 * Tells whether an area holds a point.
 * @param {number[][]} points Outline without dents.
 * @param {number[]} point Point.
 * @returns {boolean}
 */
function holds(points, [x, y]) {
    const signs = points.map(([fromX, fromY], index) => {
        const [toX, toY] = points[(index + 1) % points.length]
        return Math.sign(
            (toX - fromX) * (y - fromY) - (toY - fromY) * (x - fromX)
        )
    })
    return signs.every((sign) => sign === signs[0])
}

/**
 * Checks an outline on the board against KiCad.
 * @param {number[][]} found Found outline.
 * @param {typeof CASES[number]} expected Pad.
 * @param {number} angle Angle of the pad.
 * @param {string} message Message.
 * @param {number[]} [at] Place of the pad.
 * @returns {void}
 */
function assertOutline(found, expected, angle, message, at) {
    const area = areaOf(found)
    assert.ok(Math.abs(area - expected.area) < 0.004, `${message}: ${area}`)
    for (const corner of placed(expected.corners || [], angle, at)) {
        const nearest = Math.min(
            ...found.map(([x, y]) => Math.hypot(x - corner[0], y - corner[1]))
        )
        assert.ok(nearest < 0.0005, `${message}: ${corner} in ${found}`)
    }
    for (const point of placed(expected.inside, angle, at)) {
        assert.equal(holds(found, point), true, `${message}: ${point}`)
    }
    for (const point of placed(expected.outside, angle, at)) {
        assert.equal(holds(found, point), false, `${message}: ${point}`)
    }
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
 * Returns the points of a row as pairs.
 * @param {{ points: { x: number, y: number }[] }} row Row or geometry.
 * @returns {number[][]}
 */
function pairs({ points }) {
    return points.map(({ x, y }) => [x, y])
}

for (const pad of CASES) {
    test(`cut corners are drawn, hit, and handed on as in KiCad: ${pad.name}`, () => {
        for (const place of PLACES) {
            const message = `${pad.name} ${JSON.stringify(place)}`
            const model = readBoard({ ...pad, ...place })
            const row = rowOf(
                CircuitJsonModelAdapter.fromRendererModel(model),
                'pcb_smtpad'
            )

            assertOutline(
                drawnOutline(model, place.side),
                pad,
                place.angle,
                message
            )
            assert.equal(row.shape, 'polygon', message)
            assertOutline(pairs(row), pad, place.angle, message)
            for (const point of placed(pad.inside, place.angle)) {
                assert.equal(hits(model, point, place.side), true, message)
            }
            for (const point of placed(pad.outside, place.angle)) {
                assert.equal(hits(model, point, place.side), false, message)
            }
        }
    })
}

test('each name cuts its own corner', () => {
    const names = {
        top_left: [-1.08, -0.58],
        top_right: [1.08, -0.58],
        bottom_right: [1.08, 0.58],
        bottom_left: [-1.08, 0.58]
    }
    for (const name of Object.keys(names)) {
        const [pad] = readBoard({
            form: `(roundrect_rratio 0) (chamfer_ratio 0.2) (chamfer ${name})`
        }).pcb.kicadBoard.pads
        const outline = pairs(KicadPcbPadParser.geometryForPad(pad))

        for (const [other, point] of Object.entries(names)) {
            const [place] = placed([point], 0)
            assert.equal(holds(outline, place), other !== name, name + other)
        }
    }
})

test('drilled pads keep cut corners beside the hole and in exports', () => {
    const [, , pad] = CASES
    const model = readBoard({
        ...pad,
        angle: 90,
        drill: '0.5 (offset 0.3 0)'
    })
    // The offset turns with the pad: the copper lies above the hole.
    const at = [40, 29.7]
    const rows = CircuitJsonModelAdapter.fromRendererModel(model)

    assertOutline(drawnOutline(model, 'F'), pad, 90, 'drawing', at)
    assert.equal(rowOf(rows, 'pcb_plated_hole').shape, 'hole_with_polygon_pad')

    const project = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made',
        basePath: 'made'
    })
    const { bytes } = project.entries.find(({ path }) =>
        path.endsWith('.kicad_pcb')
    )
    const [exported] = readBytes(
        'made.kicad_pcb',
        Uint8Array.from(Buffer.from(bytes)).buffer
    ).pcb.kicadBoard.pads
    assert.deepEqual([exported.x, exported.y], [40, 30])
    assertOutline(
        pairs(KicadPcbPadParser.geometryForPad(exported)),
        pad,
        90,
        'export',
        at
    )
})

test('footprint files state cut corners of pads and of their paste', () => {
    const [, , pad] = CASES
    const model = readBytes(
        'Made.kicad_mod',
        FakeKicadBoard.bytes(`(footprint "Made" (version 20240108) (layer "F.Cu")
            (pad "1" smd roundrect (at 40 30 90) (size 2.4 1.4)
                (layers "F.Cu" "F.Mask") ${pad.form})
            (pad "" smd roundrect (at 50 30) (size 2.4 1.4)
                (layers "F.Paste") ${pad.form}))`)
    )
    const rows = CircuitJsonModelAdapter.fromRendererModel(model)

    assertOutline(pairs(rowOf(rows, 'pcb_smtpad')), pad, 90, 'copper')
    assertOutline(
        pairs(rowOf(rows, 'pcb_solder_paste')),
        pad,
        0,
        'paste',
        [50, 30]
    )
})

test('KiCad cuts corners of pads with any plain shape', () => {
    const [, , pad] = CASES
    for (const shape of ['rect', 'oval', 'circle', 'trapezoid']) {
        const model = readBoard({
            ...pad,
            shape,
            form: `(rect_delta 0 0.4) ${pad.form}`
        })
        assertOutline(drawnOutline(model, 'F'), pad, 0, shape)
        for (const point of placed(pad.outside, 0)) {
            assert.equal(hits(model, point, 'F'), false, shape)
        }
    }
})

test('pads without a cut corner stay rectangles with round corners', () => {
    const model = readBoard({
        form: '(roundrect_rratio 0.25) (chamfer_ratio 0.2)'
    })
    const row = rowOf(
        CircuitJsonModelAdapter.fromRendererModel(model),
        'pcb_smtpad'
    )

    assert.match(
        PcbSvgRenderer.render(model.pcb.kicadBoard, { side: 'front' }),
        /<rect class="pcb-pad"/u
    )
    assert.deepEqual(
        [row.shape, row.width, row.height, row.corner_radius],
        ['rect', 2.4, 1.4, 0.35]
    )
})
