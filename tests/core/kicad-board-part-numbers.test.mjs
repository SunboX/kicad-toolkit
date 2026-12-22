// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ManufacturingService } from '../../src/manufacturing.mjs'
import { Parser } from '../../src/parser.mjs'

/**
 * Places one footprint of a made-up library with the given fields.
 * @param {string} reference Reference of the part.
 * @param {Record<string, string>} [fields] Further fields by name.
 * @returns {string} KiCad footprint.
 */
function part(reference, fields = {}) {
    const properties = Object.entries({
        Reference: reference,
        Value: '10k',
        ...fields
    }).map(
        ([name, value]) =>
            `(property "${name}" "${value}" (at 0 0 0) (layer "F.Fab"))`
    )

    return `(footprint "Made:RES" (layer "F.Cu") (at 10 10)
        ${properties.join('\n')}
        (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu")))`
}

/**
 * Opens a board with the given parts.
 * @param {string[]} parts Footprints.
 * @returns {object} Parsed document.
 */
function board(...parts) {
    return Parser.parse({
        fileName: 'made.kicad_pcb',
        data: `(kicad_pcb (version 20240108) (generator "made")
            (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (49 "F.Fab" user))
            ${parts.join('\n')})`
    })
}

/**
 * Reads the number of the manufacturer that a field states.
 * @param {Record<string, string>} fields Fields of a part.
 * @returns {string | undefined}
 */
function numberOf(fields) {
    return board(part('R1', fields)).model.find(
        (row) => row.type === 'source_component'
    ).manufacturer_part_number
}

test('the placement file leaves an unknown manufacturer number empty', () => {
    const { model } = board(part('R1'), part('R2', { MPN: 'MADE-1' }))
    const rows = ManufacturingService.inspect(model).placements

    assert.deepEqual(
        rows.map((row) => [row.designator, row.manufacturerPartNumber]),
        [
            ['R1', ''],
            ['R2', 'MADE-1']
        ]
    )
    assert.deepEqual(
        model
            .filter((row) => row.type === 'source_component')
            .map((row) => row.library_reference),
        ['Made:RES', 'Made:RES']
    )
})

test('fields name the manufacturer number in several spellings', () => {
    for (const name of [
        'mpn',
        'Manufacturer Part Number',
        'Manufacturer_Part_Number',
        'Manufacturer1 Part Number',
        'ManufacturerPartNumber',
        'manufacturerpartnumber',
        'BOM_Manufacturer Part',
        'BOM_MPN',
        'MFR_PN',
        'Mfg Part No.',
        'Mfr. #'
    ]) {
        assert.equal(numberOf({ [name]: 'MADE-1' }), 'MADE-1', name)
    }
})

test('other fields state no manufacturer number', () => {
    for (const name of [
        'Manufacturer',
        'Manufacturer_Name',
        'MANUFACTURER #2',
        'Manufacturer1 ComponentHeight',
        'Part Number',
        'MPN_ALT',
        'Manufacturer Part Number URL',
        'Made Supplier Part Number'
    ]) {
        assert.equal(numberOf({ [name]: 'MADE-1' }), undefined, name)
    }
})

test('an empty field does not hide a filled one', () => {
    assert.equal(numberOf({ MPN: '', 'Mfr Part': 'MADE-2' }), 'MADE-2')
    assert.equal(numberOf({ MPN: '~', 'Mfr Part': 'MADE-2' }), 'MADE-2')
    assert.equal(numberOf({ MPN: '~' }), undefined)
})
