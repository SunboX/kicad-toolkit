// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/extensions.mjs'

const TEXT = '(effects (font (size 1.27 1.27)))'
const ROOT = '/11111111-1111-4111-8111-111111111111'

/**
 * Reads the part of a made-up sheet with one symbol.
 * @param {string} instances What the symbol states about its uses.
 * @returns {object} Component.
 */
function componentWith(instances) {
    const source = `(kicad_sch (version 20250114) (generator "made") (paper "A4")
        (lib_symbols (symbol "Made:ONE" (property "Reference" "R" (at 0 0 0) ${TEXT})
            (symbol "ONE_1_1" (pin passive line (at -5.08 0 0) (length 2.54)
                (name "A" ${TEXT}) (number "1" ${TEXT})))))
        (symbol (lib_id "Made:ONE") (at 50.8 50.8 0) (unit 1)
            (uuid "22222222-2222-4222-8222-222222222222")
            (property "Reference" "R101" (at 50.8 48 0) ${TEXT})
            (property "Value" "1k" (at 50.8 54 0) ${TEXT})
            ${instances}))`
    const { schematic } = KicadParser.parseArrayBuffer(
        'made.kicad_sch',
        new TextEncoder().encode(source).buffer
    )
    assert.equal(schematic.components.length, 1)
    assert.equal(schematic.components[0].designator, 'R101')
    return schematic.components[0]
}

test('a symbol of a sheet that is shown several times names the part of every use', () => {
    const component = componentWith(`(instances
        (project "made"
            (path "${ROOT}/a" (reference "R101") (unit 1))
            (path "${ROOT}/b" (reference "R201") (unit 2)))
        (project "other" (path "/c" (reference "R7"))))`)

    assert.deepEqual(component.uses, [
        { project: 'made', path: ROOT + '/a', reference: 'R101', unit: 1 },
        { project: 'made', path: ROOT + '/b', reference: 'R201', unit: 2 },
        { project: 'other', path: '/c', reference: 'R7', unit: 1 }
    ])
})

test('a symbol with one use, or none in older files, states no uses', () => {
    for (const instances of [
        '',
        '(instances)',
        `(instances (project "made" (path "${ROOT}" (reference "R101") (unit 1))))`
    ]) {
        assert.equal(Object.hasOwn(componentWith(instances), 'uses'), false)
    }
})

/**
 * Reads a made-up sheet with one symbol and one sheet symbol.
 * @param {{ id?: string, symbol?: string, sheet?: string }} [stated] What the file states about itself and its uses.
 * @returns {object} Schematic of the native model.
 */
function sheetWith({ id = '', symbol = '', sheet = '' } = {}) {
    const source = `(kicad_sch (version 20250114) (generator "made") ${id} (paper "A4")
        (symbol (lib_id "Made:ONE") (at 50.8 50.8 0) (unit 1)
            (uuid "22222222-2222-4222-8222-222222222222")
            (property "Reference" "R101" (at 50.8 48 0) ${TEXT})
            ${symbol})
        (sheet (at 101.6 50.8) (size 20 10)
            (uuid "33333333-3333-4333-8333-333333333333")
            (property "Sheetname" "Below" (at 101.6 50 0) ${TEXT})
            (property "Sheetfile" "below.kicad_sch" (at 101.6 62 0) ${TEXT})
            ${sheet}))`
    return KicadParser.parseArrayBuffer(
        'made.kicad_sch',
        new TextEncoder().encode(source).buffer
    ).schematic
}

test('a sheet names itself and every place where a project shows it', () => {
    const schematic = sheetWith({
        id: '(uuid "11111111-1111-4111-8111-111111111111")',
        symbol: `(instances
            (project "made"
                (path "${ROOT}/a" (reference "R101") (unit 1))
                (path "${ROOT}/b" (reference "R201") (unit 1)))
            (project "other" (path "/c" (reference "R7"))))`,
        sheet: `(instances
            (project "made"
                (path "${ROOT}/a" (page "2"))
                (path "${ROOT}/d" (page "3"))))`
    })

    assert.equal('/' + schematic.sheet.id, ROOT)
    assert.deepEqual(schematic.sheet.uses, [
        { project: 'made', path: ROOT + '/a' },
        { project: 'made', path: ROOT + '/b' },
        { project: 'other', path: '/c' },
        { project: 'made', path: ROOT + '/d' }
    ])
    assert.equal(
        schematic.sheetSymbols[0].ownerIndex,
        '33333333-3333-4333-8333-333333333333'
    )
})

test('a sheet of an older file names neither itself nor its places', () => {
    const { sheet } = sheetWith()

    assert.equal(sheet.id, '')
    assert.deepEqual(sheet.uses, [])
})
