// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { KicadExtensionResolver } from '../../src/extensions.mjs'
import { Parser } from '../../src/parser.mjs'
import { KicadPcbAreaRows } from '../../src/core/kicad/KicadPcbAreaRows.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const toMil = (value) => value / 0.0254

/**
 * Creates points from pairs of coordinates.
 * @param {number[][]} pairs Coordinates.
 * @returns {{ x: number, y: number }[]}
 */
function points(...pairs) {
    return pairs.map(([x, y]) => ({ x, y }))
}

/**
 * Writes a made-up board with filled areas on two layers.
 * @returns {string}
 */
function board() {
    return FakeKicadBoard.withNodes(`
        (zone (net 1) (net_name "A") (layers "F.Cu" "B.Cu") (hatch edge 0.5)
            (connect_pads (clearance 0.2)) (min_thickness 0.2) (fill yes)
            (polygon (pts (xy 10 10) (xy 60 10) (xy 60 40) (xy 10 40)))
            (filled_polygon (layer "F.Cu")
                (pts (xy 10 10) (xy 60 10) (xy 60 40.123456) (xy 10 40)))
            (filled_polygon (layer "B.Cu")
                (pts (xy 10 10) (xy 40 10) (xy 40 30) (xy 10 10))))`)
}

test('area rows with and without edges describe the same areas', () => {
    const square = points([0, 0], [4, 0], [4, 2], [0, 2])
    for (const [contours, count] of [
        [[square], 4],
        [[[...square, { x: 0, y: 0 }]], 4],
        [[[...square, { x: 5e-7, y: 0 }]], 4],
        [[square, points([1, 1], [2, 1], [2, 1.5])], 4],
        [[points([1, 1])], 1],
        [[[]], 0]
    ]) {
        const zone = {
            layer: 'F.Cu',
            netIndex: 2,
            netName: 'B',
            minThickness: 0.2,
            contours
        }
        const complete = KicadPcbAreaRows.build(zone, toMil, true)
        const small = KicadPcbAreaRows.build(zone, toMil, false)
        const { segments, contours: edges, ...rest } = complete

        assert.deepEqual(small, rest)
        assert.equal(segments.length, count)
        assert.equal(KicadPcbAreaRows.points(complete), null)
        assert.equal(KicadPcbAreaRows.points(small).length, count)
        assert.deepEqual(
            segments.map(({ x1, y1 }) => [x1, y1]),
            KicadPcbAreaRows.points(small).map(({ x, y }) => [
                toMil(x),
                toMil(y)
            ])
        )
        for (const row of [complete, small]) {
            assert.equal(KicadPcbAreaRows.isFilled(row), count > 0)
        }
        assert.deepEqual(KicadPcbAreaRows.withoutEdges([complete]), [rest])
        assert.equal(edges.length > 1, contours.length > 1)
    }
    const open = { layer: 'F.Cu', points: square }
    assert.equal(
        KicadPcbAreaRows.points(KicadPcbAreaRows.build(open, toMil, false)),
        square
    )
})

test('the outline of a board keeps its edges', () => {
    const outline = { layer: 'Edge.Cuts', segments: [{ x1: 0 }] }
    const [row] = KicadPcbAreaRows.withoutEdges([outline])
    assert.equal(row, outline)
    assert.equal(KicadPcbAreaRows.isFilled(outline), true)
    assert.equal(KicadPcbAreaRows.isFilled({ segments: [] }), false)
})

test('areas of a document are the same with and without edges', () => {
    const [complete, small] = ['kicad.native-model', 'kicad.view-model'].map(
        (extension) =>
            Parser.parse(
                { fileName: 'made.kicad_pcb', data: board() },
                { extensions: [extension] }
            )
    )
    const pours = small.model.filter(({ type }) => type === 'pcb_copper_pour')
    assert.equal(pours.length, 2)
    assert.deepEqual(small.model, complete.model)

    // Rows and native model share their points, so a message has them once.
    const { pcb } = KicadExtensionResolver.nativeModel(small)
    const shared = new Set(
        pcb.kicadBoard.drawings.flatMap((zone) => zone.points || [])
    )
    for (const pour of pours) {
        const path = pour.points || pour.brep_shape?.outer_ring?.vertices
        assert.ok(path.length > 2)
        assert.equal(
            path.every((point) => shared.has(point)),
            true
        )
    }
})
