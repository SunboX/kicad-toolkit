// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'

const { child, children } = SExpressionTree

const EFFECTS = '(effects (font (size 1.2 1.2) (thickness 0.15)))'

/**
 * Writes a text of a footprint, a field, or the text of a dimension.
 * @param {string} kind Kind of the text.
 * @param {{ angle: number, at?: string, mark?: string }} options Angle, and where the file unlocks the text.
 * @returns {string}
 */
function item(kind, { angle, at = '', mark = '' }) {
    if (kind === 'text') {
        return `(fp_text user "7L" (at 2 1 ${angle}${at}) ${mark}
            (layer "F.SilkS") ${EFFECTS})`
    }
    if (kind === 'field') {
        return `(property "Reference" "7L" (at 2 1 ${angle}${at}) ${mark}
            (layer "F.SilkS") ${EFFECTS})`
    }
    return `(dimension (type ${kind}) (layer "F.SilkS")
        (pts (xy 6 14) (xy 7 12)) ${kind === 'leader' ? '' : '(height 1)'}
        (format (units 0) (units_format 0) (precision 2)
            (override_value "7L"))
        (style (thickness 0.15) (arrow_length 0.8) (text_position_mode 2))
        (gr_text "7L" (at 10 10 ${angle}${at}) ${mark} (layer "F.SilkS")
            ${EFFECTS}))`
}

/**
 * Reads a made-up board.
 * @param {string} body Items of the board.
 * @returns {object[]}
 */
function read(body) {
    return KicadParser.parseArrayBuffer(
        'fake.kicad_pcb',
        new TextEncoder().encode(`(kicad_pcb (version 20260206)
            (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user)
                (7 "B.SilkS" user))
            ${body})`).buffer
    )
}

/**
 * Reads a made-up board with one footprint.
 * @param {string} content Items of the footprint.
 * @param {number} [angle] Angle of the footprint.
 * @returns {object[]}
 */
function readPart(content, angle = 0) {
    return read(`(footprint "made" (layer "F.Cu") (at 30 20 ${angle})
        ${content}
        (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu")))`)
}

/**
 * Finds the row of the text.
 * @param {object[]} rows Rows.
 * @returns {object}
 */
function textRow(rows) {
    return rows.find(({ text }) => text === '7L')
}

/**
 * Exports rows as a board and finds the text in its footprint.
 * @param {object[]} rows Rows.
 * @returns {Array}
 */
function exportedText(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows)
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const [footprint] = children(
        SExpressionParser.parse(new TextDecoder().decode(bytes)),
        'footprint'
    )
    return [
        ...children(footprint, 'fp_text'),
        ...children(footprint, 'property')
    ].find((node) => node[2] === '7L')
}

const KINDS = ['text', 'field', 'leader', 'radial', 'aligned']
const UNLOCKED = [
    { mark: '(unlocked yes)' },
    { mark: '(unlocked)' },
    { at: ' unlocked' }
]

test('rows tell which texts of parts KiCad does not keep upright', () => {
    for (const kind of KINDS) {
        for (const options of UNLOCKED) {
            for (const angle of [0, 90, 180]) {
                const row = textRow(readPart(item(kind, { ...options, angle })))
                assert.equal(row.is_unlocked, true, `${kind} at ${angle}`)
            }
        }
        for (const mark of ['', '(unlocked no)']) {
            const row = textRow(readPart(item(kind, { angle: 180, mark })))
            assert.equal('is_unlocked' in row, false, `${kind} ${mark}`)
        }
    }
})

test('texts of the board state no such mark', () => {
    const rows = read(
        `(gr_text "7L" (at 2 1 180) (layer "F.SilkS") ${EFFECTS})`
    )
    assert.equal('is_unlocked' in textRow(rows), false)
    assert.equal(
        'is_unlocked' in textRow(read(item('leader', { angle: 180 }))),
        false
    )
})

test('exported parts keep the mark of texts that stand upright', () => {
    for (const kind of KINDS) {
        for (const angle of [0, 90]) {
            const unlocked = exportedText(
                readPart(item(kind, { angle, mark: '(unlocked yes)' }))
            )
            assert.deepEqual(
                child(unlocked, 'unlocked'),
                ['unlocked', 'yes'],
                `${kind} at ${angle}`
            )

            const kept = exportedText(readPart(item(kind, { angle })))
            assert.equal(child(kept, 'unlocked'), undefined, kind)
        }
    }
})

test('a text that stands on its head is unlocked without a mark too', () => {
    const rows = readPart(item('text', { angle: 180, mark: '(unlocked yes)' }))
    delete textRow(rows).is_unlocked

    assert.deepEqual(child(exportedText(rows), 'unlocked'), ['unlocked', 'yes'])
})
