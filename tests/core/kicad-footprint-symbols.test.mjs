// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/extensions.mjs'

const SHEET = '33333333-3333-4333-8333-33333333333a'
const SYMBOL = '22222222-2222-4222-8222-22222222222b'

/**
 * Reads the component of a made-up board with one footprint.
 * @param {string} path What the footprint states about its symbol.
 * @returns {object} Component.
 */
function componentWith(path) {
    const source = `(kicad_pcb (version 20240108) (generator "made")
        (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
        (footprint "Made:LAND" (layer "F.Cu") (at 10 10)
            (property "Reference" "R7" (at 0 0 0) (layer "F.SilkS"))
            ${path}
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))))`
    const { pcb } = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        new TextEncoder().encode(source).buffer
    )
    assert.equal(pcb.components.length, 1)
    assert.equal(pcb.components[0].designator, 'R7')
    return pcb.components[0]
}

test('a component of a board names the symbol that it was placed for', () => {
    assert.equal(
        componentWith(`(path "/${SHEET}/${SYMBOL}")`).symbolPath,
        `/${SHEET}/${SYMBOL}`
    )
    assert.equal(
        componentWith(`(path "/${SYMBOL.toUpperCase()}")`).symbolPath,
        '/' + SYMBOL
    )
})

test('time stamps of older boards become the ids that sheets state for them', () => {
    assert.equal(
        componentWith('(path /5C0DE12A/7F3)').symbolPath,
        '/00000000-0000-0000-0000-00005c0de12a/00000000-0000-0000-0000-0000000007f3'
    )
})

test('a footprint without a symbol names none', () => {
    assert.equal('symbolPath' in componentWith(''), false)
    assert.equal('symbolPath' in componentWith('(path "")'), false)
})
