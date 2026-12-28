// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser, PcbScene3dBuilder } from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'

const MM_PER_MIL = 0.0254
const fileName = 'round.kicad_pcb'

/** A can: its outline is a circle, straight lines only draw the plus sign. */
const CAN = (side) => `
    (fp_line (start -2 -2) (end -1 -2) (layer "${side}.Fab"))
    (fp_line (start -1.5 -2.5) (end -1.5 -1.5) (layer "${side}.Fab"))
    (fp_circle (center 2 0) (end 7 0) (layer "${side}.Fab"))`

/** A flat front of 4 mm with a half circle behind it. */
const HALF_ROUND = (side) => `
    (fp_line (start -2 1) (end 2 1) (layer "${side}.Fab"))
    (fp_arc (start -2 1) (mid 0 -1) (end 2 1) (layer "${side}.Fab"))`

/**
 * Builds a board of one part with two pads.
 * @param {string} drawing Drawing of the part.
 * @param {{ side?: string, angle?: number }} [place] Face and turn.
 * @returns {ArrayBuffer} Board file.
 */
function board(drawing, { side = 'F', angle = 0 } = {}) {
    return new TextEncoder().encode(`(kicad_pcb (version 20241229)
        (gr_rect (start 0 0) (end 60 60) (layer "Edge.Cuts"))
        (footprint "Made:CP_Part" (layer "${side}.Cu") (at 30 20 ${angle})
            (property "Reference" "C1")
            ${drawing}
            (pad "1" thru_hole circle (at 0 0) (size 1.6 1.6) (drill 0.8) (layers "*.Cu"))
            (pad "2" thru_hole circle (at 4 0) (size 1.6 1.6) (drill 0.8) (layers "*.Cu"))))`)
        .buffer
}

/**
 * Measures the only part of a board.
 * @param {ArrayBuffer} data Board file.
 * @returns {object} Fabrication body in mm.
 */
function measured(data) {
    return Parser.parse({ fileName, data }).model.find(
        (row) => row.type === 'pcb_component'
    ).fabrication_body
}

/**
 * Compares lengths up to a thousandth of a millimeter.
 * @param {number[]} actual Lengths in mm.
 * @param {number[]} expected Lengths in mm.
 */
function near(actual, expected) {
    actual.forEach((value, index) =>
        assert.ok(
            Math.abs(value - expected[index]) < 1e-3,
            `${actual.join(', ')} mm, expected ${expected.join(', ')} mm`
        )
    )
}

test('A part with a round outline is as large as its circle on both faces at every turn', () => {
    for (const side of ['F', 'B']) {
        for (const angle of [0, 30, 45, 90, 217]) {
            const { center, size } = measured(board(CAN(side), { side, angle }))
            const turn = (angle * Math.PI) / 180
            near([size.x, size.y], [10, 10])
            near(
                [center.x, center.y],
                [30 + 2 * Math.cos(turn), 20 - 2 * Math.sin(turn)]
            )
        }
    }
})

test('An arc counts as far as it bulges, along the axes of the part', () => {
    for (const angle of [0, 30, 90, 217]) {
        const { center, size } = measured(board(HALF_ROUND('F'), { angle }))
        near([size.x, size.y], [4, 2])
        near([center.x, center.y], [30, 20])
    }
    const whole = `(fp_arc (start -3 0) (mid 3 0) (end -3 0) (layer "F.Fab"))`
    const { size } = measured(board(whole, { angle: 30 }))
    near([size.x, size.y], [6, 6])
})

test('A curve counts up to its line, not up to its control points', () => {
    const curve = `(fp_line (start -2 0) (end 2 0) (layer "F.Fab"))
        (fp_curve (pts (xy -2 0) (xy -2 -4) (xy 2 -4) (xy 2 0)) (layer "F.Fab"))`
    const { size } = measured(board(curve))
    near([size.x, size.y], [4, 3])
})

test('The 3D view draws the stand-in body of a round part in its full size', () => {
    const doc = KicadParser.parseArrayBuffer(fileName, board(CAN('F')))
    const [part] = PcbScene3dBuilder.build(doc).components
    const { width, depth } = part.body.sizeMil
    near([width * MM_PER_MIL, depth * MM_PER_MIL], [10, 10])
    near([part.boardPositionMil.x * MM_PER_MIL], [32])
})
