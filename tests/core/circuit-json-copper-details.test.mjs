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

/** Copper sides as KiCad and as the rows name them. */
const SIDES = [
    ['F', 'top'],
    ['B', 'bottom']
]

/**
 * Writes the line of a shape.
 * @param {number} width Width in millimeters.
 * @param {string} [type] Style.
 * @returns {string}
 */
const stroke = (width, type = 'solid') =>
    `(stroke (width ${width}) (type ${type}))`

/**
 * Parses a made-up board.
 * @param {string[]} items Items of the board.
 * @returns {object[]}
 */
function parse(items) {
    const bytes = new TextEncoder().encode(`(kicad_pcb (version 20260206)
        (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (1 "F.Mask" user)
            (3 "B.Mask" user) (5 "F.SilkS" user))
        (net 0 "") (net 1 "FAKE-A")
        ${items.join('\n')})`)
    return KicadParser.parseArrayBuffer('fake.kicad_pcb', bytes.buffer)
}

/**
 * Returns the rows of traces and copper pours.
 * @param {object[]} model Rows.
 * @returns {object[]}
 */
const copperOf = (model) =>
    model.filter(({ type }) => ['pcb_trace', 'pcb_copper_pour'].includes(type))

/**
 * Exports rows as a KiCad project.
 * @param {object[]} model Rows.
 * @param {RegExp} name Name of the wanted file.
 * @returns {Array}
 */
function exported(model, name) {
    const { entries } = CircuitJsonKicadProjectExporter.export(model)
    return SExpressionParser.parse(
        new TextDecoder().decode(
            entries.find(({ path }) => name.test(path)).bytes
        )
    )
}

/**
 * Lists the ends of traces along x.
 * @param {object[]} rows Traces.
 * @returns {number[][]}
 */
const spans = (rows) => rows.map(({ route }) => route.map(({ x }) => x))

/**
 * Computes the area of a loop.
 * @param {{ x: number, y: number }[]} loop Corners.
 * @returns {number}
 */
const areaOf = (loop) =>
    Math.abs(
        loop.reduce((sum, { x, y }, index) => {
            const next = loop[(index + 1) % loop.length]
            return sum + (x * next.y - next.x * y) / 2
        }, 0)
    )

/** Verifies the lengths of dashes, dots, and gaps, which follow the width. */
test('dashed lines on copper are one trace for every dash', () => {
    const expected = {
        dash: [
            [4, 8.4],
            [10, 14.4],
            [16, 20.4]
        ],
        dash_dot: [
            [4, 8.4],
            [10, 10.08],
            [11.68, 16.08],
            [17.68, 17.76],
            [19.36, 22]
        ],
        dash_dot_dot: [
            [4, 8.4],
            [10, 10.08],
            [11.68, 11.76],
            [13.36, 17.76],
            [19.36, 19.44],
            [21.04, 21.12]
        ]
    }

    for (const [side, layer] of SIDES) {
        for (const [style, ends] of Object.entries(expected)) {
            const model = parse([
                `(gr_line (start 4 3) (end 22 3) ${stroke(0.4, style)}
                    (layer "${side}.Cu") (net 1))`
            ])
            const rows = copperOf(model)

            assert.deepEqual(spans(rows), ends, style)
            for (const row of rows) {
                assert.equal(row.source_type, 'gr_line')
                assert.equal(row.stroke_width, 0.4)
                assert.equal(row.route[0].layer, layer)
                assert.ok(row.source_trace_id)
            }
            assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
        }
        const dots = copperOf(
            parse([
                `(gr_line (start 4 3) (end 22 3) ${stroke(0.4, 'dot')}
                    (layer "${side}.Cu"))`
            ])
        )
        assert.equal(dots.length, 11)
        assert.deepEqual(spans(dots).slice(0, 2), [
            [4, 4.08],
            [5.68, 5.76]
        ])
    }
})

/** Verifies closed shapes. KiCad does not fill them once they have gaps. */
test('dashed shapes on copper have no filling', () => {
    const rect = copperOf(
        parse([
            `(gr_rect (start 0 0) (end 6 6) ${stroke(0.4, 'dash')} (fill yes)
                (layer "F.Cu"))`
        ])
    )
    assert.deepEqual(
        rect.map(({ type, route }) => [
            type,
            ...route.flatMap(({ x, y }) => [x, y])
        ]),
        [
            ['pcb_trace', 0, 0, 4.4, 0],
            ['pcb_trace', 6, 0, 6, 4.4],
            ['pcb_trace', 6, 6, 1.6, 6],
            ['pcb_trace', 0, 6, 0, 1.6]
        ]
    )

    const circle = copperOf(
        parse([
            `(gr_circle (center 0 0) (end 5 0) ${stroke(0.4, 'dash')}
                (fill yes) (layer "F.Cu"))`
        ])
    )
    assert.equal(circle.length, 6)
    assert.ok(circle.every(({ shape }) => shape === 'arc'))
    assert.ok(
        circle.every(({ route }) =>
            route.every(({ x, y }) => Math.abs(Math.hypot(x, y) - 5) < 1e-5)
        )
    )
})

/** Verifies dimensions, whose files state no lines. */
test('dimensions on copper draw their lines and their text', () => {
    for (const [side, layer] of SIDES) {
        const model = parse([
            `(dimension (type aligned) (layer "${side}.Cu")
                (pts (xy 4 10) (xy 16 10)) (height -4)
                (style (thickness 0.2) (arrow_length 1.27)
                    (arrow_direction outward) (extension_height 0.5)
                    (extension_offset 0.5))
                (gr_text "12 mm" (at 10 4.4 0) (layer "${side}.Cu")
                    (effects (font (size 1 1) (thickness 0.15)))))`
        ])
        const rows = copperOf(model)

        assert.equal(rows.length, 7)
        assert.deepEqual(
            rows
                .slice(0, 3)
                .map(({ route }) => route.flatMap(({ x, y }) => [x, y])),
            [
                [4, 9.5, 4, 5.5],
                [16, 9.5, 16, 5.5],
                [4, 6, 16, 6]
            ]
        )
        assert.ok(rows.every(({ route }) => route[0].layer === layer))
        assert.deepEqual(
            model
                .filter(({ source_layer: name }) => name === `${side}.Cu`)
                .flatMap((row) => (row.text ? [[row.text, row.layer]] : [])),
            [['12 mm', layer]]
        )
    }
})

/** Verifies markers, and that images stay out as in KiCad. */
test('targets on copper are copper, images are not', () => {
    const [ring, ...lines] = copperOf(
        parse(['(target plus (at 5 5) (size 3) (width 0.2) (layer "F.Cu"))'])
    )

    assert.deepEqual(ring.route[0].x, 6)
    assert.deepEqual(
        lines.map(({ route }) => route.flatMap(({ x, y }) => [x, y])),
        [
            [3.5, 5, 6.5, 5],
            [5, 3.5, 5, 6.5]
        ]
    )
    assert.deepEqual(
        copperOf(
            parse(['(image (at 5 5) (layer "F.Cu") (scale 1) (data "AAAA"))'])
        ),
        []
    )
})

/**
 * Writes a made-up barcode.
 * @param {string} side Side of the board.
 * @param {string} [more] Kind of the code and its cut.
 * @returns {string}
 */
const barcode = (side, more = '(type qr) (knockout no)') =>
    `(barcode (at 10 10 0) (layer "${side}.Cu") (size 7 7) (text "A")
        (text_height 1) (ecc_level L) (hide yes) ${more})`

/** Verifies the areas of codes, which have holes. */
test('barcodes on copper are areas with holes', () => {
    const [top, bottom] = SIDES.map(([side, layer]) => {
        const model = parse([barcode(side)])
        const rows = copperOf(model)
        assert.ok(rows.every((row) => row.type === 'pcb_copper_pour'))
        assert.ok(rows.every((row) => row.layer === layer))
        assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
        return rows
    })
    // The ring of a finder is seven modules wide and has a hole of five.
    const [ring] = top
    assert.equal(ring.shape, 'brep')
    assert.equal(ring.brep_shape.inner_rings.length, 1)
    const module = 7 / 21
    const sizes = [
        ring.brep_shape.outer_ring,
        ring.brep_shape.inner_rings[0]
    ].map(({ vertices }) => areaOf(vertices) / module ** 2)
    assert.ok(Math.abs(sizes[0] - 49) < 1e-3)
    assert.ok(Math.abs(sizes[1] - 25) < 1e-3)

    // Seen from above, a code on the bottom is mirrored.
    const places = (rows, sign) =>
        rows
            .flatMap(({ points }) => points)
            .map(({ x, y }) =>
                [(x - 10) * sign, y - 10]
                    .map((value) => Math.round(value * 1000) + 0)
                    .join()
            )
            .sort()
    assert.deepEqual(places(bottom, -1), places(top, 1))
})

/** Verifies a code that is cut out of a plate. */
test('a barcode that is cut out leaves the rest of its plate', () => {
    const more = '(type code39) (knockout yes) (margins 1 1)'
    const [plate] = copperOf(parse([barcode('F', more)])).sort(
        (left, right) => areaOf(right.points) - areaOf(left.points)
    )

    assert.equal(plate.shape, 'brep')
    // Three characters with five bars each.
    assert.equal(plate.brep_shape.inner_rings.length, 15)
})

/** Verifies copper that KiCad leaves without solder mask. */
test('copper that is on the mask layer too is bare', () => {
    for (const [side, layer] of SIDES) {
        const on = `(layers "${side}.Cu" "${side}.Mask")`
        const model = parse([
            `(gr_line (start 4 3) (end 22 3) ${stroke(0.4)} ${on}
                (solder_mask_margin 0.1))`,
            `(gr_rect (start 0 0) (end 6 6) ${stroke(0)} (fill yes) ${on})`,
            `(segment (start 1 1) (end 4 1) (width 0.2) ${on} (net 1))`,
            `(gr_line (start 4 9) (end 22 9) ${stroke(0.4)}
                (layer "${side}.Cu"))`
        ])
        const traces = model.filter(({ type }) => type === 'pcb_trace')
        const bare = traces.filter(
            (row) => row.is_covered_with_solder_mask === false
        )
        const [plate] = model.filter(({ type }) => type === 'pcb_copper_pour')

        assert.equal(traces.length, 3)
        assert.equal(bare.length, 2)
        assert.ok(traces.every(({ route }) => route[0].layer === layer))
        assert.deepEqual(
            traces.flatMap((row) => row.solder_mask_margin ?? []),
            [0.1]
        )
        assert.equal(plate.covered_with_solder_mask, false)
        assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)

        // The way back to KiCad keeps the opening, and draws it once.
        const board = exported(model, /\.kicad_pcb$/u)
        const open = ['gr_line', 'gr_poly', 'segment']
            .flatMap((type) => children(board, type))
            .filter((node) => child(node, 'layers'))
        assert.equal(open.length, 3)
        for (const node of open) {
            assert.deepEqual(child(node, 'layers').slice(1), [
                `${side}.Cu`,
                `${side}.Mask`
            ])
        }
        assert.ok(Number(child(board, 'version')[1]) >= 20241229)
    }
})

/** Verifies that a board without bare copper stays readable for KiCad 8. */
test('only bare copper asks for the file format of KiCad 9', () => {
    const version = (tail) =>
        Number(
            child(
                exported(
                    parse([
                        `(gr_line (start 4 3) (end 9 3) ${stroke(0.4)} ${tail})`
                    ]),
                    /\.kicad_pcb$/u
                ),
                'version'
            )[1]
        )

    assert.ok(version('(layer "F.Cu")') < version('(layers "F.Cu" "F.Mask")'))
})

/** Verifies that holes survive in KiCad, whose polygons have none. */
test('areas with holes go back to KiCad as one outline', () => {
    const rows = copperOf(parse([barcode('F')]))
    const area = rows.reduce(
        (sum, { points, brep_shape: shape }) =>
            sum +
            (shape
                ? areaOf(shape.outer_ring.vertices) -
                  shape.inner_rings.reduce(
                      (holes, { vertices }) => holes + areaOf(vertices),
                      0
                  )
                : areaOf(points)),
        0
    )
    const board = exported(parse([barcode('F')]), /\.kicad_pcb$/u)
    const drawn = children(board, 'gr_poly').map((node) =>
        areaOf(
            children(child(node, 'pts'), 'xy').map(([, x, y]) => ({
                x: Number(x),
                y: Number(y)
            }))
        )
    )

    assert.equal(drawn.length, rows.length)
    assert.ok(
        Math.abs(drawn.reduce((sum, value) => sum + value, 0) - area) < 1e-3
    )
})

/**
 * Writes a made-up placed footprint.
 * @param {string} side Side of the board.
 * @param {string} items Items of the footprint.
 * @returns {string}
 */
const footprint = (side, items) =>
    `(footprint "Fake:P" (layer "${side}.Cu") (at 30 20 90)
        (property "Reference" "U1" (at 0 0 0) (layer "F.SilkS")) ${items})`

/** Verifies parts, whose shapes move with them and whose codes do not. */
test('parts draw dashes, dimensions, and barcodes on copper', () => {
    for (const [side, layer] of SIDES) {
        const model = parse([
            footprint(
                side,
                `(fp_line (start 0 0) (end 6 0) ${stroke(0.2, 'dash')}
                    (layer "${side}.Cu"))
                (dimension (type aligned) (layer "${side}.Cu")
                    (pts (xy 4 10) (xy 16 10)) (height -4)
                    (style (thickness 0.3) (arrow_length 1.27)))
                ${barcode(side)}`
            )
        ])
        const rows = copperOf(model)
        const dashes = rows.filter((row) => row.source_type === 'fp_line')
        const lines = rows.filter((row) => row.stroke_width === 0.3)
        const xs = rows
            .filter((row) => row.type === 'pcb_copper_pour')
            .flatMap(({ points }) => points.map(({ x }) => x))

        assert.ok(rows.every((row) => row.pcb_component_id))
        assert.ok(
            rows.every((row) => (row.layer ?? row.route[0].layer) === layer)
        )
        assert.equal(dashes.length, 2)
        // The part is turned by a quarter, so its line runs along y.
        assert.ok(dashes.every(({ route }) => Math.abs(route[1].x - 30) < 1e-6))
        assert.ok(dashes.every(({ route }) => route[1].y <= 20))
        // KiCad states dimensions and barcodes by their place on the board.
        assert.ok(
            lines.some(({ route }) => route.every(({ y }) => y === 6)),
            side
        )
        assert.ok(Math.abs(Math.min(...xs) - 6.5) < 1e-6)
        assert.ok(Math.abs(Math.max(...xs) - 13.5) < 1e-6)
    }
})

/** Verifies that a dimension on the outline layer does not cut the board. */
test('a dimension beside the outline leaves the size of the board', () => {
    const board = parse([
        `(gr_rect (start 0 0) (end 20 10) ${stroke(0.1)} (fill no)
            (layer "Edge.Cuts"))`,
        `(dimension (type aligned) (layer "Edge.Cuts")
            (pts (xy 0 0) (xy 20 0)) (height -8)
            (style (thickness 0.2) (arrow_length 1.27)))`
    ]).find(({ type }) => type === 'pcb_board')

    assert.deepEqual([board.width, board.height], [20, 10])
    assert.deepEqual(board.center, { x: 10, y: 5 })
})
