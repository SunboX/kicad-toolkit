// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const { child, children } = SExpressionTree
const MODEL = `(model "made/part.step"
    (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))`

/**
 * Writes one made-up footprint with a pad, a line, a text, and a 3D model.
 * @param {string} reference Reference text.
 * @param {number} x Horizontal place.
 * @param {string} [id] Node with the unique id.
 * @returns {string}
 */
function part(reference, x, id = '') {
    return `(footprint "Made:Mark" (layer "F.Cu") ${id} (at ${x} 20)
        (property "Reference" "${reference}" (at 0 -3) (layer "F.SilkS")
            (effects (font (size 1 1) (thickness 0.15))))
        (fp_line (start -1 -1) (end 1 -1)
            (stroke (width 0.12) (type solid)) (layer "F.SilkS"))
        (pad "1" smd rect (at 0 0) (size 1 0.5) (layers "F.Cu" "F.Mask"))
        ${MODEL})`
}

/**
 * Reads a made-up board.
 * @param {string[]} parts Footprint nodes.
 * @returns {object[]} CircuitJSON rows.
 */
function rowsOf(parts) {
    return [
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(FakeKicadBoard.withNodes(parts.join('\n')))
        )
    ]
}

/**
 * Lists one field of all rows of a type.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} type Row type.
 * @param {string} field Field name.
 * @returns {unknown[]}
 */
function values(rows, type, field) {
    return rows.filter((row) => row.type === type).map((row) => row[field])
}

test('every footprint with a repeated reference is a part of its own', () => {
    const rows = rowsOf([
        part('REF**', 10, '(uuid "aaaa-01")'),
        part('REF**', 30, '(uuid "aaaa-02")'),
        part('R1', 50, '(uuid "aaaa-03")')
    ])
    const parts = rows.filter((row) => row.type === 'pcb_component')

    assert.deepEqual(
        parts.map((row) => row.center.x),
        [10, 30, 50]
    )
    for (const [type, field] of [
        ['source_component', 'source_component_id'],
        ['pcb_component', 'pcb_component_id'],
        ['cad_component', 'cad_component_id'],
        ['source_port', 'source_port_id'],
        ['pcb_port', 'pcb_port_id'],
        ['pcb_smtpad', 'pcb_smtpad_id']
    ]) {
        const ids = values(rows, type, field)
        assert.equal(ids.length, 3, type)
        assert.equal(new Set(ids).size, 3, type)
    }
    assert.deepEqual(values(rows, 'source_component', 'name'), [
        'REF**',
        'REF**',
        'R1'
    ])
    for (const type of [
        'cad_component',
        'pcb_port',
        'pcb_smtpad',
        'pcb_silkscreen_path',
        'pcb_silkscreen_text'
    ]) {
        assert.deepEqual(
            values(rows, type, 'pcb_component_id'),
            parts.map((row) => row.pcb_component_id),
            type
        )
    }
})

test('a further part takes its unique id, and unique references keep theirs', () => {
    const alone = rowsOf([part('LOGO', 10, '(uuid "aaaa-01")')])
    const both = rowsOf([
        part('LOGO', 10, '(uuid "aaaa-01")'),
        part('LOGO', 30, '(tstamp "bbbb-02")')
    ])
    const [first] = values(alone, 'pcb_component', 'pcb_component_id')

    assert.match(first, /_pcb_component_logo$/u)
    assert.deepEqual(values(both, 'pcb_component', 'pcb_component_id'), [
        first,
        first + '_bbbb_02'
    ])
    // Another part in between does not change the ids.
    assert.deepEqual(
        values(
            rowsOf([
                part('LOGO', 10, '(uuid "aaaa-01")'),
                part('LOGO', 20, '(uuid "cccc-03")'),
                part('LOGO', 30, '(tstamp "bbbb-02")')
            ]),
            'pcb_component',
            'pcb_component_id'
        ),
        [first, first + '_cccc_03', first + '_bbbb_02']
    )
})

test('parts without a unique id of their own are counted', () => {
    const ids = (parts) =>
        values(rowsOf(parts), 'pcb_component', 'pcb_component_id').map((id) =>
            id.replace(/^.*_pcb_component_/u, '')
        )

    assert.deepEqual(ids([part('LOGO', 10), part('LOGO', 20)]), [
        'logo',
        'logo_2'
    ])
    assert.deepEqual(
        ids([10, 20, 30].map((x) => part('LOGO', x, '(uuid "aaaa-01")'))),
        ['logo', 'logo_aaaa_01', 'logo_aaaa_01_2']
    )
    // Ids drop the case and the punctuation of a reference.
    assert.deepEqual(ids([part('MP+', 10), part('mp', 20)]), ['mp', 'mp_2'])
})

test('a reference that looks like a position does not take the pads of others', () => {
    const rows = rowsOf([part('1', 10), part('0', 30), part('J1', 50)])
    const place = new Map(
        rows
            .filter((row) => row.type === 'pcb_component')
            .map((row) => [row.pcb_component_id, row.center.x])
    )

    assert.deepEqual(
        rows
            .filter((row) => row.type === 'pcb_smtpad')
            .map((row) => [row.x, place.get(row.pcb_component_id)]),
        [
            [10, 10],
            [30, 30],
            [50, 50]
        ]
    )
})

test('repeated references come back to KiCad as separate footprints', () => {
    const { entries } = CircuitJsonKicadProjectExporter.export(
        rowsOf([part('REF**', 10), part('REF**', 30), part('REF**', 50)]),
        { projectName: 'made' }
    )
    const entry = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const footprints = children(
        SExpressionParser.parse(new TextDecoder().decode(entry.bytes)),
        'footprint'
    )

    assert.deepEqual(
        footprints
            .map((node) => FakeKicadBoard.numbers(child(node, 'at'))[0])
            .sort(),
        [10, 30, 50]
    )
    assert.equal(
        new Set(footprints.map((node) => child(node, 'uuid')[1])).size,
        3
    )
    for (const node of footprints) {
        assert.equal(children(node, 'property')[0][2], 'REF**')
        assert.equal(children(node, 'pad').length, 1)
        assert.equal(children(node, 'model').length, 1)
    }
})
