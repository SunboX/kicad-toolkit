// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonConformanceChecker,
    KicadParser
} from '../../src/legacy-parser.mjs'

/**
 * Parses a made-up board with one part.
 * @param {string} drawings Drawings of the part.
 * @param {string} [boardDrawings] Drawings of the board itself.
 * @param {string} [version] Version of the file format.
 * @returns {object[]}
 */
function parse(drawings, boardDrawings = '', version = '20240108') {
    const bytes = new TextEncoder().encode(`(kicad_pcb (version ${version})
        (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
        (footprint "Fake:Part" (layer "F.Cu") (at 20 10)
            (fp_text reference "U1" (at 0 0) (layer "F.SilkS"))
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))
            ${drawings})
        ${boardDrawings})`)
    return KicadParser.parseArrayBuffer('fake.kicad_pcb', bytes.buffer)
}

/**
 * Returns the rows of one type.
 * @param {object[]} model Rows.
 * @param {string} type Row type.
 * @returns {object[]}
 */
function rowsOf(model, type) {
    return model.filter((row) => row.type === type)
}

/** Verifies drawings on layers, which have no row type of their own. */
test('drawings on layers for notes, masks, and paste are notes', () => {
    const layers = [
        'Dwgs.User',
        'Cmts.User',
        'Eco1.User',
        'Eco2.User',
        'User.3',
        'Margin',
        'F.Mask',
        'B.Mask',
        'F.Paste',
        'F.Adhes'
    ]
    const line = (kind, layer) =>
        `(${kind} (start -1 2) (end 1 2) (layer "${layer}")
            (stroke (width 0.2) (type solid)))`
    const model = parse(
        [...layers, 'F.SilkS', 'F.Fab', 'F.CrtYd', 'F.Cu']
            .map((layer) => line('fp_line', layer))
            .join('\n'),
        line('gr_line', 'Dwgs.User') + line('gr_line', 'Edge.Cuts')
    )
    const notes = rowsOf(model, 'pcb_note_path')
    const owned = notes.filter((row) => row.pcb_component_id)

    assert.deepEqual(
        owned.map((row) => row.source_layer),
        layers
    )
    assert.equal(new Set(notes.map((row) => row.pcb_note_path_id)).size, 11)
    assert.deepEqual(
        owned
            .filter((row) => row.layer === 'bottom')
            .map((r) => r.source_layer),
        ['B.Mask']
    )
    assert.equal(owned[0].stroke_width, 0.2)
    assert.equal(owned[0].route.length, 2)
    assert.deepEqual(
        notes.filter((row) => !row.pcb_component_id).map((r) => r.source_layer),
        ['Dwgs.User']
    )
    for (const type of [
        'pcb_silkscreen_path',
        'pcb_fabrication_note_path',
        'pcb_courtyard_outline'
    ]) {
        assert.equal(rowsOf(model, type).length, 1, type)
    }
    assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
})

/** Verifies that a measure draws its own lines and not the one it measures. */
test('dimensions add no line between the points they measure', () => {
    const model = parse(
        '',
        `(dimension (type aligned) (layer "Dwgs.User")
            (pts (xy 0 0) (xy 10 0)) (height 5)
            (gr_text "10 mm" (at 5 4) (layer "Dwgs.User")))`
    )

    const rows = rowsOf(model, 'pcb_note_path')
    // Two reach out, the text splits the third, and four are arrows.
    assert.equal(rows.length, 8)
    assert.ok(rows.every(({ route }) => route.some(({ y }) => y !== 0)))
    assert.equal(rowsOf(model, 'pcb_note_text').length, 1)
})

/** Verifies that a curve is not the line through its control points. */
test('curves run along the curve', () => {
    const [row] = rowsOf(
        parse(`(fp_curve (pts (xy -4 0) (xy -4 -4) (xy 4 -4) (xy 4 0))
            (layer "Dwgs.User") (stroke (width 0.1) (type solid)))`),
        'pcb_note_path'
    )
    const heights = row.route.map((point) => point.y)
    const middle = row.route[(row.route.length - 1) / 2]

    assert.ok(row.route.length > 20)
    assert.equal(Math.max(...heights) - Math.min(...heights), 3)
    assert.equal(Math.abs(middle.y - row.route[0].y), 3)
})

/**
 * Verifies files without a fill. KiCad fills their polygons, and circles and
 * rectangles, whose line has no width.
 */
test('drawings of earlier versions are filled as KiCad fills them', () => {
    const shapes = [
        '(fp_poly (pts (xy 0 0) (xy 1 0) (xy 1 1))',
        '(fp_circle (center 0 0) (end 1 0)',
        '(fp_rect (start 0 0) (end 1 1)'
    ]
    const filled = (rest, version) =>
        rowsOf(
            parse(
                shapes
                    .map((shape) => `${shape} (layer "Dwgs.User") ${rest})`)
                    .join('\n'),
                '',
                version
            ),
            'pcb_note_path'
        ).map((row) => row.fill === true)

    assert.deepEqual(filled('(width 0)', '4'), [true, true, true])
    assert.deepEqual(filled('', '4'), [true, true, true])
    assert.deepEqual(filled('(width 0.1)', '4'), [true, false, false])
    assert.deepEqual(filled('(stroke (width 0) (type solid)) (fill no)'), [
        false,
        false,
        false
    ])
    assert.deepEqual(filled('(stroke (width 0.1) (type solid)) (fill yes)'), [
        true,
        true,
        true
    ])
})
