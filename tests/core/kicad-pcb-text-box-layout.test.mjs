// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { CircuitJsonModelAdapter, KicadParser } from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const RECT = '(start 10 10) (end 22 18)'
const SLANTED =
    '(pts (xy 10 20) (xy 20.392305 14) (xy 24.392305 20.928203) (xy 14 26.928203))'
const MARGINS = '(margins 0.5 0.2 1.2 0.9)'
const LINE = '(stroke (width 0.4) (type solid))'
const WORDS = 'BOX one two three four'

// Frames with the places and the lines that KiCad 10 gives their texts.
const CASES = [
    {
        name: 'level text keeps its margins',
        box: {},
        x: 10.3,
        y: 10,
        lines: 'BOX'
    },
    {
        name: 'lower right corner',
        box: { justify: 'right bottom' },
        x: 21,
        y: 17.3,
        lines: 'BOX'
    },
    {
        name: 'centered text needs no margins',
        box: { justify: '' },
        x: 16,
        y: 14,
        lines: 'BOX'
    },
    { name: 'upright text', box: { angle: 90 }, x: 10, y: 17.7, lines: 'BOX' },
    {
        name: 'text on its head',
        box: { angle: 180, justify: 'right top' },
        x: 11,
        y: 18,
        lines: 'BOX'
    },
    {
        name: 'text that reads down',
        box: { angle: 270, justify: 'left bottom' },
        x: 10.7,
        y: 10.3,
        lines: 'BOX'
    },
    {
        name: 'mirrored text starts on the right',
        box: { justify: 'left top mirror' },
        x: 21,
        y: 10,
        lines: 'BOX'
    },
    {
        name: 'slanted text',
        box: { frame: SLANTED, angle: 30 },
        x: 10.533,
        y: 19.9232,
        lines: 'BOX'
    },
    {
        name: 'slanted text at the other end',
        box: { frame: SLANTED, angle: 210, justify: 'right bottom' },
        x: 11.4892,
        y: 20.1794,
        lines: 'BOX'
    },
    {
        name: 'margins that the file does not state',
        box: { margins: '' },
        x: 10.75,
        y: 10.75,
        lines: 'BOX'
    },
    {
        name: 'frame without a line',
        box: { line: '' },
        x: 10.5,
        y: 10.2,
        lines: 'BOX'
    },
    {
        name: 'long lines break',
        box: { text: WORDS },
        x: 10.3,
        y: 10,
        lines: 'BOX one two\nthree four'
    },
    {
        name: 'upright lines break at the other margins',
        box: { text: WORDS, angle: 90 },
        x: 10,
        y: 17.7,
        lines: 'BOX one\ntwo three\nfour'
    },
    {
        name: 'slanted lines break',
        box: { text: WORDS, frame: SLANTED, angle: 30 },
        x: 10.533,
        y: 19.9232,
        lines: 'BOX one two\nthree four'
    },
    {
        name: 'written lines stay',
        box: { text: 'BOX one\\ntwo' },
        x: 10.3,
        y: 10,
        lines: 'BOX one\ntwo'
    },
    {
        name: 'several spaces',
        box: { text: 'BOX one two   three  four' },
        x: 10.3,
        y: 10,
        lines: 'BOX one two\nthree  four'
    },
    {
        name: 'braces hold words together',
        box: { text: 'BOX ~{one two} x_{1 2} three' },
        x: 10.3,
        y: 10,
        lines: 'BOX ~{one two}\nx_{1 2} three'
    },
    {
        name: 'a pen that the file does not state',
        box: { text: 'BOX one one iii', pen: '' },
        x: 10.3,
        y: 10,
        lines: 'BOX one one\niii'
    },
    {
        name: 'part turned by 90 degrees',
        box: { text: WORDS },
        turn: 90,
        x: 50,
        y: 19.7,
        lines: 'BOX one two\nthree four'
    },
    {
        name: 'part turned by 35 degrees',
        box: { text: WORDS, justify: 'right bottom' },
        turn: 35,
        x: 66.8465,
        y: 32.0771,
        lines: 'BOX one two\nthree four'
    },
    {
        name: 'upright text of a turned part',
        box: { text: WORDS, angle: 90, justify: 'left' },
        turn: 250,
        x: 18.0831,
        y: 39.0497,
        lines: 'BOX one\ntwo\nthree\nfour'
    }
]

/**
 * Writes one text box.
 * @param {string} kind Name of the node.
 * @param {{ text?: string, frame?: string, margins?: string, line?: string, angle?: number, justify?: string, pen?: string }} box Box.
 * @returns {string}
 */
function textBox(kind, box) {
    return `(${kind} "${box.text ?? 'BOX'}" ${box.frame ?? RECT}
        ${box.margins ?? MARGINS} (angle ${box.angle ?? 0}) (layer "F.SilkS")
        (effects (font (size 1 1) ${box.pen ?? '(thickness 0.15)'})
            (justify ${box.justify ?? 'left top'}))
        (border yes) ${box.line ?? LINE})`
}

/**
 * Reads the nodes of a made-up board.
 * @param {string} nodes KiCad nodes.
 * @returns {object} Renderer model.
 */
function readBoard(nodes) {
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes))
    )
}

/**
 * Finds the row of the text that starts with BOX.
 * @param {string} nodes KiCad nodes.
 * @returns {{ text: string, anchor_position: { x: number, y: number } }}
 */
function textRow(nodes) {
    return CircuitJsonModelAdapter.fromRendererModel(readBoard(nodes)).find(
        ({ text }) => text?.startsWith('BOX')
    )
}

/**
 * Checks the place and the lines of a text.
 * @param {object} row Row of the text.
 * @param {{ x: number, y: number, lines: string }} expected Place in the file and lines in KiCad.
 * @param {string} name Name of the case.
 */
function assertPlaced(row, expected, name) {
    assert.equal(row.text, expected.lines, name)
    assert.ok(
        Math.hypot(
            row.anchor_position.x - expected.x,
            row.anchor_position.y - expected.y
        ) < 0.001,
        `${name}: ${JSON.stringify(row.anchor_position)}`
    )
}

for (const { name, box, turn, ...expected } of CASES) {
    test(`text of a box lies as in KiCad: ${name}`, () => {
        const nodes =
            turn === undefined
                ? textBox('gr_text_box', box)
                : `(footprint "Made:Text" (layer "F.Cu") (at 40 30 ${turn})
                    ${textBox('fp_text_box', box)})`
        assertPlaced(textRow(nodes), expected, name)
    })
}

test('texts of table cells lie as in KiCad', () => {
    const cells = [0, 1].map(
        (column) => `(table_cell "BOX${column} one two three"
            (start ${column * 12} 0) (end ${column * 12 + 12} 7)
            (margins 0.5 0.4 0.9 0.6) (span 1 1) (angle 0) (layer "F.SilkS")
            (effects (font (size 1 1) (thickness 0.15)) (justify left top)))`
    )
    const rows = CircuitJsonModelAdapter.fromRendererModel(
        readBoard(`(footprint "Made:Table" (layer "F.Cu") (at 40 30 90)
            (table (column_count 2) (layer "F.SilkS")
                (border (external yes) (header yes)
                    (stroke (width 0.1) (type solid)))
                (separators (rows yes) (cols yes)
                    (stroke (width 0.1) (type solid)))
                (column_widths 12 12) (row_heights 7)
                (cells ${cells.join(' ')})))`)
    ).filter(({ text }) => text?.startsWith('BOX'))

    assert.equal(rows.length, 2)
    rows.forEach((row, column) => {
        assertPlaced(
            row,
            {
                x: 40.4,
                y: 29.5 - column * 12,
                lines: `BOX${column} one two\nthree`
            },
            `cell ${column}`
        )
    })
})

test('lines break after the variables of a text are resolved', () => {
    const { text } = textRow(`(property "Note" "one two three four")
        ${textBox('gr_text_box', { text: 'BOX ${Note}' })}`)

    assert.equal(text, 'BOX one two\nthree four')
})

test('exported texts of boxes in parts stay turned with their part', () => {
    const board =
        readBoard(`(footprint "Made:Text" (layer "F.Cu") (at 40 30 180)
        ${textBox('fp_text_box', {})})`)
    const text = board.pcb.texts.find(({ value }) => value === 'BOX')

    assert.equal(text.isUnlocked, true)
    assert.equal(text.rotation, 180)
})
