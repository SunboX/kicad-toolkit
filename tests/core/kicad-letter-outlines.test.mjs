// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/extensions.mjs'

const RING = '(pts (xy 11 12) (xy 15 12) (xy 15 16) (xy 11 16))'
const HOLE = '(pts (xy 12 13) (xy 14 13) (xy 14 15))'
const LETTERS = `(polygon ${RING} ${HOLE}) (polygon ${RING})`

/**
 * Builds the rows of a made-up board and returns that of its text.
 * @param {string} content Items of the board.
 * @returns {object}
 */
function rowOf(content) {
    const source = `(kicad_pcb (version 20241229) (generator "pcbnew")
        (general (thickness 1.6))
        (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (1 "F.Mask" user)
            (3 "B.Mask" user) (5 "F.SilkS" user) (25 "Edge.Cuts" user))
        (gr_rect (start 0 0) (end 60 40) (stroke (width 0.1) (type solid))
            (fill no) (layer "Edge.Cuts"))
        ${content})`
    const { buffer } = new TextEncoder().encode(source)
    const rows = KicadParser.parseArrayBuffer('fake.kicad_pcb', buffer)
    return rows.find((row) => row.text === '7L')
}

/**
 * Writes a text with letters that KiCad has stored.
 * @param {string} layer Layer.
 * @param {string} [wording] Wording that the letters belong to.
 * @param {string} [head] First entries of the node.
 * @returns {string}
 */
function text(layer, wording = '7L', head = 'gr_text') {
    return `(${head} "7L" (at 2 1 0) (layer "${layer}")
        (effects (font (face "Made Font") (size 1 1) (thickness 0.1)))
        (render_cache "${wording}" 0 ${LETTERS}))`
}

test('rows of texts on mask layers state the stored letters', () => {
    for (const layer of ['F.Mask', 'B.Mask']) {
        const letters = rowOf(text(layer)).letter_outlines
        assert.deepEqual(
            letters.map((rings) => rings.map((ring) => ring.length)),
            [[4, 3], [4]]
        )
        assert.deepEqual(letters[0][0][1], { x: 15, y: 12 })
        assert.deepEqual(letters[0][1][2], { x: 14, y: 15 })
    }
})

test('the letters of a text in a part are places on the board', () => {
    const part = (layer) => `(footprint "made" (layer "F.Cu") (at 30 20 90)
        ${text(layer, '7L', 'fp_text user')}
        (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu")))`
    assert.deepEqual(rowOf(part('F.Mask')).letter_outlines[1][0][0], {
        x: 11,
        y: 12
    })
})

test('letters of an earlier wording and of other layers are left out', () => {
    for (const content of [
        text('F.Mask', '7K'),
        text('F.SilkS'),
        text('F.Cu'),
        '(gr_text "7L" (at 2 1 0) (layer "F.Mask") (effects (font (size 1 1))))'
    ]) {
        assert.equal('letter_outlines' in rowOf(content), false)
    }
})
