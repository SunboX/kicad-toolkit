// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import {
    CircuitJsonConformanceChecker,
    KicadParser
} from '../../src/legacy-parser.mjs'

const { child, children } = SExpressionTree

/** Sides of the silkscreen as KiCad and as the rows name them. */
const SIDES = [
    ['F', 'top'],
    ['B', 'bottom']
]

/** Writes a dashed line of a part or of the board. */
const dashes = (kind, layer) =>
    `(${kind} (start 0 3) (end 18 3) (stroke (width 0.4) (type dash))
        (layer "${layer}"))`

/** Writes a barcode, which can be cut out of a plate. */
const barcode = (layer, type, isKnockout) =>
    `(barcode (at 10 10 0) (layer "${layer}") (size 7 7) (text "FAKE-7")
        (text_height 1) (type ${type}) (ecc_level L) (hide yes)
        (knockout ${isKnockout ? 'yes' : 'no'}) (margins 1 1))`

/**
 * Parses a made-up board with one part.
 * @param {string} items Items of the board.
 * @param {string} [drawings] Drawings of the part.
 * @returns {object[]}
 */
function parse(items, drawings = '') {
    const bytes = new TextEncoder().encode(`(kicad_pcb (version 20260206)
        (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user)
            (7 "B.SilkS" user))
        (footprint "Fake:Part" (layer "F.Cu") (at 40 10)
            (property "Reference" "U1" (at 0 0) (layer "F.Fab"))
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))
            ${drawings})
        ${items})`)
    return KicadParser.parseArrayBuffer('fake.kicad_pcb', bytes.buffer)
}

/** Returns the drawn paths of one layer of the file. */
const pathsOf = (model, layer) =>
    model.filter(
        ({ type, source_layer: source }) =>
            type.endsWith('_path') && source === layer
    )

/** Computes the area of a loop. */
const areaOf = (loop) =>
    Math.abs(
        loop.reduce((sum, { x, y }, index) => {
            const next = loop[(index + 1) % loop.length]
            return sum + (x * next.y - next.x * y) / 2
        }, 0)
    )

/** Computes the area of all filled paths. */
const filledArea = (rows) =>
    rows
        .filter(({ fill }) => fill)
        .reduce((sum, { route }) => sum + areaOf(route), 0)

/** Verifies the gaps of dashed lines, which belong to the drawing. */
test('dashed lines on the silkscreen are one path for every dash', () => {
    for (const [side, layer] of SIDES) {
        const name = `${side}.SilkS`
        const model = parse(dashes('gr_line', name), dashes('fp_line', name))
        const rows = pathsOf(model, name)
        const ends = (type) =>
            rows
                .filter((row) => row.type === type)
                .map(({ route }) =>
                    route.map(({ x }) => Math.round(x * 100) / 100)
                )

        assert.deepEqual(ends('pcb_note_path'), [
            [0, 4.4],
            [6, 10.4],
            [12, 16.4]
        ])
        assert.deepEqual(ends('pcb_silkscreen_path'), [
            [40, 44.4],
            [46, 50.4],
            [52, 56.4]
        ])
        for (const row of rows) {
            assert.equal(row.layer, layer)
            assert.equal(row.stroke_width, 0.4)
        }
        assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
    }
})

/** Verifies that every row has a name of its own. */
test('the pieces of a drawing have different names', () => {
    const model = parse(
        dashes('gr_line', 'F.SilkS') + barcode('F.SilkS', 'qr', true),
        dashes('fp_line', 'F.SilkS')
    )
    const ids = pathsOf(model, 'F.SilkS').map(
        (row) => row.pcb_note_path_id || row.pcb_silkscreen_path_id
    )

    assert.ok(ids.length > 10)
    assert.equal(new Set(ids).size, ids.length)
})

/** Verifies closed shapes. KiCad does not fill them once they have gaps. */
test('dashed shapes on the silkscreen have no filling', () => {
    const rows = pathsOf(
        parse(`(gr_rect (start 0 0) (end 6 6) (fill yes)
            (stroke (width 0.4) (type dash)) (layer "F.SilkS"))`),
        'F.SilkS'
    )

    assert.equal(rows.length, 4)
    assert.ok(rows.every(({ fill, shape }) => !fill && shape === 'line'))
})

/** Verifies the bars of codes against the bars of the same code on copper. */
test('barcodes on the silkscreen show the bars that copper has', () => {
    for (const [side] of SIDES) {
        for (const type of ['qr', 'code39']) {
            for (const isKnockout of [false, true]) {
                const copper = parse(barcode(`${side}.Cu`, type, isKnockout))
                    .filter((row) => row.type === 'pcb_copper_pour')
                    .reduce((sum, row) => {
                        const { outer_ring: outer, inner_rings: inner } =
                            row.brep_shape || {
                                outer_ring: { vertices: row.points },
                                inner_rings: []
                            }
                        return inner.reduce(
                            (area, { vertices }) => area - areaOf(vertices),
                            sum + areaOf(outer.vertices)
                        )
                    }, 0)
                const name = `${side}.SilkS`
                const rows = pathsOf(
                    parse(barcode(name, type, isKnockout)),
                    name
                )

                assert.ok(copper > 5)
                assert.ok(Math.abs(filledArea(rows) - copper) < 0.001)
                for (const row of rows) {
                    assert.equal(row.stroke_width, 0)
                    assert.equal(row.holes, undefined)
                    assert.deepEqual(row.route[0], row.route.at(-1))
                }
            }
        }
    }
})

/** Verifies dimensions, whose files state no lines. */
test('dimensions on the silkscreen draw all of their lines', () => {
    for (const [side, layer] of SIDES) {
        const name = `${side}.SilkS`
        const rows = pathsOf(
            parse(`(dimension (type aligned) (layer "${name}")
                (pts (xy 4 10) (xy 16 10)) (height -4)
                (style (thickness 0.2) (arrow_length 1.27)
                    (arrow_direction outward) (extension_height 0.5)
                    (extension_offset 0.5)))
                (target plus (at 30 10) (size 4) (width 0.2)
                    (layer "${name}"))`),
            name
        )
        const target = rows.filter(({ source_type: type }) => type === 'target')

        assert.ok(target.length > 1)
        assert.equal(rows.length - target.length, 7)
        assert.ok(rows.every((row) => row.layer === layer && !row.fill))
        // No line joins the points that the dimension measures.
        assert.ok(
            rows
                .filter((row) => !target.includes(row))
                .every(({ route }) => route.some(({ y }) => y !== 10))
        )
    }
})

/** Verifies courtyards, whose outline states the place of a part. */
test('a dashed courtyard stays one outline', () => {
    const rows = parse(
        '',
        `(fp_rect (start -3 -3) (end 3 3) (fill no)
            (stroke (width 0.05) (type dash)) (layer "F.CrtYd"))`
    ).filter(({ type }) => type.startsWith('pcb_courtyard'))

    assert.deepEqual(
        rows.map(({ type, width, height }) => [type, width, height]),
        [['pcb_courtyard_rect', 6, 6]]
    )
})

/** Verifies the way back to KiCad, which knows no areas with holes either. */
test('drawings on the silkscreen go back to KiCad with the same look', () => {
    const model = parse(
        dashes('gr_line', 'F.SilkS') + barcode('F.SilkS', 'qr', true)
    )
    const { entries } = CircuitJsonKicadProjectExporter.export(model)
    const board = SExpressionParser.parse(
        new TextDecoder().decode(
            entries.find(({ path }) => path.endsWith('.kicad_pcb')).bytes
        )
    )
    const isSilk = (node) => child(node, 'layer')?.[1] === 'F.SilkS'
    const polygons = children(board, 'gr_poly').filter(isSilk)
    const area = polygons.reduce(
        (sum, node) =>
            sum +
            areaOf(
                children(child(node, 'pts'), 'xy').map(([, x, y]) => ({
                    x: Number(x),
                    y: Number(y)
                }))
            ),
        0
    )

    assert.equal(children(board, 'gr_line').filter(isSilk).length, 3)
    assert.ok(area > 5)
    assert.ok(
        Math.abs(area - filledArea(pathsOf(model, 'F.SilkS'))) < 0.001,
        String(area)
    )
})
