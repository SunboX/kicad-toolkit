// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/legacy-parser.mjs'

/** Stated angles and the ones that KiCad 10 draws in a footprint. */
const ANGLES = [
    [0, 0],
    [45, 45],
    [90, 90],
    [91, -89],
    [135, -45],
    [180, 0],
    [225, 45],
    [270, 90],
    [271, -89],
    [315, -45]
]

const KINDS = ['leader', 'radial', 'aligned', 'orthogonal']

/**
 * Writes a dimension with a text.
 * @param {{ kind?: string, angle: number, layer?: string, style?: string, text?: string }} options Dimension.
 * @returns {string}
 */
function dimension({ kind = 'leader', angle, layer = 'F.Cu', style, text }) {
    const justify = layer.startsWith('B.') ? '(justify mirror)' : ''
    return `(dimension (type ${kind}) (layer "${layer}")
        (pts (xy 6 14) (xy 7 12))
        ${kind === 'leader' ? '' : '(height 1)'}
        (format (units 0) (units_format 0) (precision 2)
            (override_value "7L"))
        (style (thickness 0.15) (arrow_length 0.8) (text_position_mode 2)
            ${style || ''})
        (gr_text "7L" (at 10 10 ${angle}) ${text || ''} (layer "${layer}")
            (effects (font (size 1.2 1.2) (thickness 0.15)) ${justify})))`
}

/**
 * Parses a made-up board and returns the angle of its one text.
 * @param {string} item Item with the text.
 * @param {string | null} [footprintSide] Side of the footprint around the item, or none.
 * @returns {number} Angle above -180 and up to 180 degrees, as seen from above.
 */
function angleOf(item, footprintSide = null) {
    const body = footprintSide
        ? `(footprint "made" (layer "${footprintSide}.Cu") (at 30 20 180)
              ${item})`
        : item
    const bytes = new TextEncoder().encode(`(kicad_pcb (version 20260206)
        (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user)
            (7 "B.SilkS" user))
        ${body})`)
    const texts = KicadParser.parseArrayBuffer(
        'fake.kicad_pcb',
        bytes.buffer
    ).filter(({ text }) => text === '7L')
    assert.equal(texts.length, 1)
    const [{ ccw_rotation: angle = 0, layer }] = texts
    // Rows on the bottom count their angle as their side is seen.
    const seen = layer === 'bottom' ? (360 - angle) % 360 : angle % 360
    return seen > 180 ? seen - 360 : seen <= -180 ? seen + 360 : seen
}

test('texts of dimensions in footprints stay readable', () => {
    for (const side of ['F', 'B']) {
        for (const layer of [`${side}.Cu`, `${side}.SilkS`]) {
            for (const kind of KINDS) {
                for (const [angle, drawn] of ANGLES) {
                    assert.equal(
                        angleOf(dimension({ kind, angle, layer }), side),
                        drawn,
                        `${kind} on ${layer} at ${angle}`
                    )
                }
            }
        }
    }
})

test('texts of dimensions on the board keep their angle', () => {
    for (const layer of ['F.Cu', 'B.Cu']) {
        for (const kind of KINDS) {
            for (const [angle] of ANGLES) {
                const stated = angle > 180 ? angle - 360 : angle
                assert.equal(
                    angleOf(dimension({ kind, angle, layer })),
                    stated,
                    `${kind} on ${layer} at ${angle}`
                )
            }
        }
    }
})

test('texts that follow their dimension stay readable on the board too', () => {
    const style = '(keep_text_aligned yes)'
    for (const [angle, drawn] of ANGLES) {
        for (const kind of ['radial', 'aligned', 'orthogonal']) {
            assert.equal(
                angleOf(dimension({ kind, angle, style })),
                drawn,
                `${kind} at ${angle}`
            )
        }
        // The text of a leader has no line that it could follow.
        assert.equal(
            angleOf(dimension({ angle, style })),
            angle > 180 ? angle - 360 : angle
        )
    }
})

test('unlocked texts of dimensions in footprints keep their angle', () => {
    for (const text of ['(unlocked yes)', '(unlocked)']) {
        assert.equal(angleOf(dimension({ angle: 135, text }), 'F'), 135)
        assert.equal(
            angleOf(dimension({ angle: 135, layer: 'B.Cu', text }), 'B'),
            135
        )
    }
    assert.equal(
        angleOf(dimension({ angle: 135, text: '(unlocked no)' }), 'F'),
        -45
    )
})
