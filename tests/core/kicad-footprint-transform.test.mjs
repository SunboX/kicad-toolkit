// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/extensions.mjs'
import { KicadPcbParser } from '../../src/core/kicad/KicadPcbParser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

/** Reads the assembly and the board from a made-up file. */
function assembly(text) {
    return KicadParser.parseArrayBufferToRendererModel(
        'assembly.kicad_pcb',
        FakeKicadBoard.bytes(text)
    )
}

/** Reads the public rows, including the 3D placement of each model. */
function rows(text) {
    return KicadParser.parseArrayBuffer(
        'assembly.kicad_pcb',
        FakeKicadBoard.bytes(text)
    )
}

test('transform and at give the same board geometry, pick and place data and model placements', () => {
    for (const side of ['F', 'B']) {
        for (const turn of [0, -90, 37.5, 180]) {
            const original = FakeKicadBoard.withPart({
                side,
                x: 42.375,
                y: 27.125,
                turn,
                parts: `(model "case.step" (offset (xyz 1 2 0.1))
                    (scale (xyz 2 3 4)) (rotate (xyz 0 15 45)))`
            })
            const current = original.replace(
                `(at 42.375 27.125 ${turn})`,
                `(transform (rotate ${turn}) (scale 1 1) (translate 42.375 27.125))`
            )
            assert.notEqual(current, original)
            const actual = assembly(current)
            const expected = assembly(original)
            assert.deepEqual(actual.pcb.kicadBoard, expected.pcb.kicadBoard)
            assert.deepEqual(actual.pnp, expected.pnp)
            const currentRows = rows(current)
            assert.deepEqual(currentRows, rows(original))
            const cad = currentRows.find((row) => row.type === 'cad_component')
            assert.equal(cad.position.x, 42.375)
            assert.equal(cad.position.y, 27.125)
            assert.deepEqual(cad.model_scale, { x: 2, y: 3, z: 4 })
            assert.deepEqual(cad.model_rotation, { x: 0, y: 15, z: 45 })
        }
    }
})

test('placement defaults are local to each part and accept legacy modules on the same board', () => {
    const board = KicadPcbParser.parse(`(kicad_pcb
        (module "A" (layer "B.Cu") (at 8 -6 15))
        (footprint "B" (transform (translate -3.1 2.5)) (model "b.step" (rotate (xyz 0 0 40))))
        (footprint "C" (transform (rotate -45)))
        (footprint "D" (pad "1" smd rect (at 3 2 20) (size 1 1) (layers "F.Cu")))
        (footprint "E" (at 0 0 15) (transform (translate 1 2) (scale 0 -2))
            (pad "1" smd rect (at 2 3) (size 1 1) (layers "F.Cu"))))`)
    assert.deepEqual(
        board.footprints.map(({ x, y, rotation }) => [x, y, rotation]),
        [
            [8, -6, 15],
            [-3.1, 2.5, 0],
            [0, 0, -45],
            [0, 0, 0],
            [1, 2, 0]
        ]
    )
    assert.deepEqual(
        board.pads.map(({ x, y }) => [x, y]),
        [
            [3, 2],
            [3, 5]
        ]
    )
})

test('footprint scale applies before rotation, with pad and text angles in board coordinates', () => {
    const board = KicadPcbParser.parse(`(kicad_pcb (version 20260616)
        (footprint "Scaled" (layer "F.Cu")
            (transform (translate 20 30) (rotate 90) (scale 2 3))
            (property "Reference" "A1" (at 1 -2 0) (layer "F.SilkS")
                (effects (font (size 1 2) (thickness 0.1))))
            (fp_line (start 1 2) (end 2 0) (stroke (width 0.1) (type solid)) (layer "F.SilkS"))
            (fp_rect (start 1 2) (end 3 4) (layer "F.Fab"))
            (fp_poly (pts (xy 1 2) (xy 3 0) (xy 4 2)) (layer "F.Fab"))
            (pad "1" smd custom (at 1 2 90) (size 1 1) (layers "F.Cu")
                (primitives (gr_poly (pts (xy 0 0) (xy 1 2) (xy 3 0)) (width 0) (fill yes))))))`)
    const [pad] = board.pads
    assert.deepEqual([pad.x, pad.y, pad.rotation], [26, 28, 90])
    assert.deepEqual(pad.customPrimitives[0].points[1], { x: 2, y: 6 })
    const [text] = board.texts
    assert.deepEqual([text.x, text.y, text.rotation], [14, 28, 0])
    assert.deepEqual([text.sizeX, text.sizeY, text.thickness], [4, 3, 0.25])
    const [line, rect, poly] = board.drawings
    assert.equal(line.strokeWidth, 0.25)
    assert.deepEqual(line.start, { x: 26, y: 28 })
    assert.deepEqual(line.end, { x: 20, y: 26 })
    assert.deepEqual(rect.points[2], { x: 32, y: 24 })
    assert.deepEqual(poly.points[0], line.start)
})

test('unequal scales turn a circle and an arc into an ellipse and an open path', () => {
    const {
        drawings: [ellipse, ...arc]
    } = KicadPcbParser.parse(`(kicad_pcb
        (footprint "Round" (transform (translate 8 9) (scale 2 1))
            (fp_circle (center 0 0) (end 1 0) (layer "F.Fab"))
            (fp_arc (start 1 0) (mid 0 1) (end -1 0) (layer "F.Fab"))))`)
    assert.equal(ellipse.type, 'polygon')
    for (const { x, y } of ellipse.points) {
        assert.ok(Math.abs((x - 8) ** 2 / 4 + (y - 9) ** 2 - 1) < 1e-10)
    }
    assert.ok(arc.length > 2)
    assert.deepEqual(arc[0].start, { x: 10, y: 9 })
    assert.deepEqual(arc.at(-1).end, { x: 6, y: 9 })
    assert.ok(arc.every((part) => part.type === 'line' && part.start.y >= 9))
})

test('only new footprint zone outlines and their holes are local to the footprint', () => {
    for (const version of [20260615, 20260616]) {
        const placement =
            version < 20260616
                ? '(at 10 20 90)'
                : '(transform (translate 10 20) (rotate 90))'
        const polygon = '(polygon (pts (xy 1 0) (xy 4 0) (xy 4 4)))'
        const {
            zoneSemantics: [board, part]
        } = KicadPcbParser.parse(`(kicad_pcb (version ${version})
            (zone (layer "F.Cu") ${polygon})
            (footprint "Box" (layer "F.Cu") ${placement}
                (zone (layer "F.Cu") ${polygon} (polygon (pts (xy 3 1) (xy 3 2) (xy 2 1))))))`)
        assert.deepEqual(board.points[0], { x: 1, y: 0 })
        assert.deepEqual(
            part.points[0],
            version < 20260616 ? { x: 1, y: 0 } : { x: 10, y: 19 }
        )
        assert.deepEqual(
            part.holes[0][0],
            version < 20260616 ? { x: 3, y: 1 } : { x: 11, y: 17 }
        )
    }
})
