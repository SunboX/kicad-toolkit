// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/legacy-parser.mjs'

/**
 * Parses a sheet with one paper declaration.
 * @param {string} paper Paper node source.
 * @returns {object}
 */
function sheetFor(paper) {
    return KicadParser.parseArrayBuffer(
        'generic-paper.kicad_sch',
        new TextEncoder().encode(
            `(kicad_sch (version 20211123) (generator eeschema) ${paper})`
        ).buffer
    ).schematic.sheet
}

/**
 * Selects the fields that a paper decides.
 * @param {object} sheet Sheet metadata.
 * @returns {Array}
 */
function paperFields(sheet) {
    return [
        sheet.paperSize,
        sheet.width,
        sheet.height,
        sheet.sourceWidth,
        sheet.sourceHeight,
        sheet.xZones,
        sheet.yZones
    ]
}

test('KicadParser takes the size of a custom paper from its declaration', () => {
    assert.deepEqual(paperFields(sheetFor('(paper "User" 500 260)')), [
        'User',
        500,
        260,
        500,
        260,
        10,
        5
    ])
})

test('KicadParser turns a named paper upright', () => {
    assert.deepEqual(paperFields(sheetFor('(paper "A3" portrait)')), [
        'A3',
        297,
        420,
        297,
        420,
        6,
        8
    ])
})

test('KicadParser knows the inch papers of KiCad', () => {
    const sizes = Object.fromEntries(
        ['A', 'B', 'C', 'D', 'E', 'USLetter', 'USLegal', 'USLedger'].map(
            (name) => {
                const sheet = sheetFor(`(paper "${name}")`)
                return [name, [sheet.width, sheet.height]]
            }
        )
    )

    assert.deepEqual(sizes, {
        A: [279.4, 215.9],
        B: [431.8, 279.4],
        C: [558.8, 431.8],
        D: [863.6, 558.8],
        E: [1117.6, 863.6],
        USLetter: [279.4, 215.9],
        USLegal: [355.6, 215.9],
        USLedger: [431.8, 279.4]
    })
})

test('KicadParser falls back to A4 without a usable paper size', () => {
    for (const paper of [
        '',
        '(paper "Unknown")',
        '(paper "User")',
        '(paper "User" 0 260)',
        '(paper "User" -500 260)',
        '(paper "User" wide 260)'
    ]) {
        const sheet = sheetFor(paper)
        assert.deepEqual([sheet.width, sheet.height], [297, 210], paper)
    }
})

test('KicadParser limits the zones of a very large custom paper', () => {
    const sheet = sheetFor('(paper "User" 1000000000 260)')

    assert.equal(sheet.xZones, 100)
    assert.equal(sheet.yZones, 5)
})
