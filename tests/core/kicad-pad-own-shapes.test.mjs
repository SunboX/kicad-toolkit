// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    CircuitJsonModelAdapter,
    KicadPcbPadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import { KicadPolygonUnion } from '../../src/core/kicad/KicadPolygonUnion.mjs'
import { FakeOwnShapePad } from '../helpers/FakeOwnShapePad.mjs'

const AREA =
    '(gr_poly (pts (xy -1 -1.5) (xy 5 -1.5) (xy 5 2) (xy -1 2)) (width 0) (fill yes))'

/**
 * Reads the only pad of a board.
 * @param {string} shapes Shapes of the pad.
 * @param {object} [options] Options of the board.
 * @returns {object}
 */
function readPad(shapes, options) {
    return FakeOwnShapePad.read(shapes, options).pcb.kicadBoard.pads[0]
}

/**
 * Builds the CircuitJSON outline of the only pad of a board.
 * @param {string} shapes Shapes of the pad.
 * @param {object} [options] Options of the board.
 * @returns {{ x: number, y: number }[]}
 */
function outline(shapes, options) {
    return CircuitJsonModelAdapter.fromRendererModel(
        FakeOwnShapePad.read(shapes, options)
    ).find(({ type }) => type === 'pcb_smtpad').points
}

/**
 * Checks the size and the box of an outline, counted from the part.
 * @param {{ x: number, y: number }[]} points Outline.
 * @param {number} size Expected size in square millimeters.
 * @param {number[]} box Expected left, upper, right, and lower end.
 * @returns {void}
 */
function assertArea(points, size, box) {
    const area = Math.abs(KicadPolygonUnion.signedArea(points))
    assert.ok(Math.abs(area - size) < size * 0.01, `size ${area}, not ${size}`)
    const xs = points.map(({ x }) => x - 40)
    const ys = points.map(({ y }) => y - 30)
    const found = [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys)
    ]
    assert.ok(
        found.every((value, index) => Math.abs(value - box[index]) < 0.005),
        `box ${found.join(' ')}, not ${box.join(' ')}`
    )
}

test('own pad shapes read the width of a line in both spellings', () => {
    const widths = ['(width 2)', '(stroke (width 2) (type solid))', ''].map(
        (width) =>
            readPad(`(gr_line (start 0 0) (end 4 0) ${width})`)
                .customPrimitives[0].strokeWidth
    )

    // KiCad gives 0.1 mm to a line that states no width.
    assert.deepEqual(widths, [2, 2, 0.1])
})

test('own pad shapes fill what earlier files fill without saying so', () => {
    const shapes = readPad(`
        (gr_poly (pts (xy 0 0) (xy 1 0) (xy 0 1)) (width 0.1))
        (gr_poly (pts (xy 0 0) (xy 1 0) (xy 0 1)) (width 0.1) (fill none))
        (gr_circle (center 2 0) (end 3 0) (width 0))
        (gr_circle (center 2 0) (end 3 0) (width 0.2))`).customPrimitives

    assert.deepEqual(
        shapes.map(({ fill, strokeWidth }) => [fill, strokeWidth]),
        [
            [true, 0.1],
            [false, 0.1],
            [true, 0],
            [false, 0.2]
        ]
    )
})

test('own pad shapes know rectangles and the arcs of earlier files', () => {
    const [rectangle, arc] = readPad(`
        (gr_rect (start 0 0) (end 4 1) (width 0.2) (fill yes))
        (gr_arc (start 2 0) (end 1 0) (angle 90) (width 0.3))`).customPrimitives

    assert.deepEqual(rectangle.points, [
        { x: 0, y: 0 },
        { x: 4, y: 0 },
        { x: 4, y: 1 },
        { x: 0, y: 1 }
    ])
    assert.deepEqual(arc.start, { x: 1, y: 0 })
    assert.ok(Math.hypot(arc.end.x - 2, arc.end.y + 1) < 1e-9)
})

test('the outline of a pad has the width of its lines and its anchor', () => {
    const line = '(gr_line (start 0 0) (end 4 0) (width 2))'
    const round = Math.PI

    assertArea(outline(line), 8 + round, [-1, -1, 5, 1])
    // Without a word on it the anchor is a disc as wide as the pad.
    assertArea(
        outline('(gr_line (start 0 0) (end 4 0) (width 0.2))', {
            size: '2 1',
            anchor: ''
        }),
        Math.PI + 3.1 * 0.2,
        [-1, -1, 4.1, 1]
    )
})

test('the outline of a pad follows the turn and the side of its part', () => {
    const shapes = AREA + '(gr_line (start 0 0) (end 0 4) (width 1))'
    // Half of the line sticks out of the area, with a round end.
    const size = 21 + 2 + Math.PI / 8

    assertArea(outline(shapes), size, [-1, -1.5, 5, 4.5])
    assertArea(
        outline(shapes, { angle: 90, turn: 90 }),
        size,
        [-1.5, -5, 4.5, 1]
    )
    assertArea(outline(shapes, { side: 'B' }), size, [-1, -1.5, 5, 4.5])
    assertArea(
        outline(shapes, { side: 'B', angle: 270, turn: 90 }),
        size,
        [-4.5, -1, 1.5, 5]
    )
})

test('the outline of a pad leaves out holes and joins pieces apart', () => {
    // The ring lies apart from the anchor. Bridge and slit have no size.
    assertArea(
        outline('(gr_circle (center 2 0) (end 3 0) (width 0.2) (fill none))'),
        2 * Math.PI * 0.2 + 0.16,
        [-0.2, -1.1, 3.1, 1.1]
    )
})

test('a pad that is one area keeps the corners that the file states', () => {
    assert.deepEqual(
        outline(AREA).map(({ x, y }) => [x - 40, y - 30]),
        [
            [-1, -1.5],
            [5, -1.5],
            [5, 2],
            [-1, 2]
        ]
    )
})

test('marks for spokes and numbers of a pad are no copper', () => {
    const points = outline(`
        (gr_vector (start 0 0) (end 4 0) (width 1))
        (gr_bbox (start 0 0) (end 4 1))`)

    assertArea(points, 0.16, [-0.2, -0.2, 0.2, 0.2])
})

test('own pad shapes keep their width on the way back to KiCad', () => {
    const { child, children } = SExpressionTree
    const rows = CircuitJsonModelAdapter.fromRendererModel(
        FakeOwnShapePad.read('(gr_line (start 0 0) (end 4 0) (width 2))')
    )
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const root = SExpressionParser.parse(new TextDecoder().decode(bytes))
    const pad = child(children(root, 'footprint')[0], 'pad')
    const shape = child(child(pad, 'primitives'), 'gr_poly')
    const points = children(child(shape, 'pts'), 'xy').map(([, x, y]) => ({
        x,
        y
    }))

    assert.ok(
        Math.abs(Math.abs(KicadPolygonUnion.signedArea(points)) - 8 - Math.PI) <
            0.05
    )
})

test('areas that share sides, touch, or enclose others become one', () => {
    const box = (x, y, width, height) => [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height }
    ]
    const sizes = (areas) => {
        const { outlines, holes } = KicadPolygonUnion.unite(areas)
        return [outlines, holes].map((loops) =>
            loops
                .map((loop) =>
                    Number(KicadPolygonUnion.signedArea(loop).toFixed(6))
                )
                .sort()
        )
    }

    assert.deepEqual(sizes([box(0, 0, 2, 1), box(2, 0, 1, 1)]), [[3], []])
    assert.deepEqual(sizes([box(0, 0, 2, 2), box(0, 0, 1, 2)]), [[4], []])
    assert.deepEqual(sizes([box(0, 0, 1, 1), box(1, 1, 1, 1)]), [[1, 1], []])
    assert.deepEqual(sizes([box(0, 0, 3, 3), box(1, 1, 1, 1).reverse()]), [
        [9],
        []
    ])
    assert.deepEqual(
        sizes([
            box(0, 0, 3, 1),
            box(0, 2, 3, 1),
            box(0, 0, 1, 3),
            box(2, 0, 1, 3)
        ]),
        [[9], [-1]]
    )
    // Lines a thousandth of a millimeter wide around an area.
    assert.deepEqual(
        sizes([box(0, 0, 4, 3), box(-0.0005, -0.0005, 4.001, 0.001)]),
        [[12.002001], []]
    )
})

test('the place of a pad with own shapes is one polygon for other programs', () => {
    const { kind, points } = KicadPcbPadParser.geometryForPad(
        readPad(AREA, { turn: 90, angle: 90 })
    )

    assert.equal(kind, 'polygon')
    assertArea(points, 21, [-1.5, -5, 2, 1])
})
