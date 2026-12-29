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
