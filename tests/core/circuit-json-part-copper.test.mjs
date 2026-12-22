// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadModExporter,
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import {
    CircuitJsonConformanceChecker,
    KicadParser
} from '../../src/legacy-parser.mjs'

const { child, children } = SExpressionTree
const STROKE = '(stroke (width 0.2) (type solid))'
const NO_STROKE = '(stroke (width 0) (type solid))'
const SHAPES = {
    line: `(fp_line (start -1 2) (end 1 2) ${STROKE}`,
    arc: `(fp_arc (start -1 0) (mid 0 -1) (end 1 0) ${STROKE}`,
    circle: `(fp_circle (center 0 1) (end 0.5 1) ${STROKE} (fill none)`,
    disc: `(fp_circle (center 0 1) (end 0.5 1) ${STROKE} (fill solid)`,
    poly: `(fp_poly (pts (xy 0 0) (xy 2 0) (xy 2 1)) ${NO_STROKE} (fill solid)`,
    outlined: `(fp_poly (pts (xy 0 0) (xy 2 0) (xy 2 1)) ${STROKE} (fill solid)`
}

/**
 * Parses a made-up board of four layers with one part.
 * @param {string[]} drawings Drawings of the part.
 * @param {{ side?: 'F' | 'B', boardDrawings?: string }} [options] Side of the part, and drawings of the board itself.
 * @returns {object[]}
 */
function parse(drawings, { side = 'F', boardDrawings = '' } = {}) {
    const bytes = new TextEncoder().encode(`(kicad_pcb (version 20240108)
        (layers (0 "F.Cu" signal) (1 "In1.Cu" signal) (2 "In2.Cu" signal)
            (31 "B.Cu" signal))
        (footprint "Fake:Part" (layer "${side}.Cu") (at 20 10)
            (fp_text reference "U1" (at 0 0) (layer "${side}.SilkS"))
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "${side}.Cu"))
            ${drawings.join('\n')})
        ${boardDrawings})`)
    return KicadParser.parseArrayBuffer('fake.kicad_pcb', bytes.buffer)
}

/**
 * Puts a made-up shape on a layer.
 * @param {keyof typeof SHAPES} name Name of the shape.
 * @param {string} [layer] KiCad layer.
 * @returns {string}
 */
function on(name, layer = 'F.Cu') {
    return `${SHAPES[name]} (layer "${layer}"))`
}

/**
 * Returns the rows of traces and copper pours.
 * @param {object[]} model Rows.
 * @returns {object[]}
 */
function copperOf(model) {
    return model.filter((row) =>
        ['pcb_trace', 'pcb_copper_pour'].includes(row.type)
    )
}

/**
 * Lists the drawings on copper of an exported footprint.
 * @param {Array} footprint Footprint node.
 * @returns {{ kind: string, layer: string, width: number, fill: string | undefined, node: Array }[]}
 */
function drawnCopper(footprint) {
    return children(footprint)
        .filter(
            (node) =>
                /^fp_(?!text)/u.test(String(node[0])) &&
                String(child(node, 'layer')?.[1]).endsWith('.Cu')
        )
        .map((node) => ({
            kind: node[0],
            layer: child(node, 'layer')[1],
            width: Number(child(child(node, 'stroke'), 'width')[1]),
            fill: child(node, 'fill')?.[1],
            node
        }))
}

/**
 * Exports the part of a model as a footprint file.
 * @param {object[]} model Rows.
 * @returns {Array}
 */
function footprintOf(model) {
    const { entry } = CircuitJsonKicadModExporter.export(model)
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/** Verifies the rows of lines, which are copper as any track. */
test('lines of a footprint on copper are traces of the part', () => {
    const model = parse([on('line'), on('arc', 'In1.Cu'), on('circle', 'B.Cu')])
    const { pcb_component_id: part } = model.find(
        (row) => row.type === 'pcb_component'
    )
    const rows = copperOf(model)

    assert.deepEqual(
        rows.map((row) => [
            row.type,
            row.pcb_component_id,
            row.shape,
            row.route[0].layer
        ]),
        [
            ['pcb_trace', part, undefined, 'top'],
            ['pcb_trace', part, 'arc', 'inner1'],
            ['pcb_trace', part, 'circle', 'bottom']
        ]
    )
    assert.ok(
        rows.every((row) =>
            row.route.every(
                (point) => point.route_type === 'wire' && point.width === 0.2
            )
        )
    )
    assert.ok(rows[1].route.length > 8)
    assert.equal(rows[2].radius, 0.5)
    assert.equal(new Set(rows.map((row) => row.pcb_trace_id)).size, 3)
    assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
})

/** Verifies that areas reach as far as KiCad draws them. */
test('filled shapes of a footprint on copper are copper pours', () => {
    const model = parse([on('poly'), on('outlined'), on('disc')])
    const [poly, area, outline, disc, ...others] = copperOf(model)

    assert.equal(others.length, 0)
    assert.equal(poly.type, 'pcb_copper_pour')
    assert.equal(poly.layer, 'top')
    assert.equal(poly.points.length, 4)
    assert.deepEqual(area.points, poly.points)
    // KiCad draws the line of a polygon around its area.
    assert.equal(outline.type, 'pcb_trace')
    assert.equal(outline.route.length, 4)
    assert.equal(outline.route[0].width, 0.2)
    // The area of a circle includes its line.
    assert.equal(disc.type, 'pcb_copper_pour')
    assert.equal(disc.radius, 0.6)
    for (const { x, y } of disc.points) {
        const reach = Math.hypot(x - disc.center.x, y - disc.center.y)
        assert.ok(Math.abs(reach - 0.6) < 1e-5)
    }
    assert.equal(CircuitJsonConformanceChecker.check(model).valid, true)
})

/** Verifies copper without solder mask, which KiCad states as two layers. */
test('a shape on copper and solder mask has rows for both', () => {
    const model = parse([`${SHAPES.disc} (layers "F.Cu" "F.Mask"))`])
    const [mask, ...others] = model.filter(
        (row) => row.type === 'pcb_note_path'
    )

    assert.deepEqual(
        copperOf(model).map((row) => row.type),
        ['pcb_copper_pour']
    )
    assert.equal(others.length, 0)
    assert.equal(mask.source_layer, 'F.Mask')
    assert.equal(mask.fill, true)
})

/** Verifies that only copper of parts gets rows here. */
test('shapes without width and those of the board give no copper of a part', () => {
    const model = parse(
        [`(fp_line (start 0 0) (end 1 0) ${NO_STROKE} (layer "F.Cu"))`],
        {
            boardDrawings: `(gr_line (start 0 0) (end 1 0) ${STROKE}
                (layer "F.Cu"))`
        }
    )

    assert.deepEqual(copperOf(model), [])
})

/** Verifies that a footprint file gets every shape back as it was. */
test('a footprint file keeps the copper shapes of its part', () => {
    for (const side of ['F', 'B']) {
        const model = parse(
            Object.keys(SHAPES).map((name) => on(name, side + '.Cu')),
            { side }
        )
        const drawn = drawnCopper(footprintOf(model))

        assert.deepEqual(
            drawn.map(({ kind, width, fill }) => [kind, width, fill]).sort(),
            [
                ['fp_arc', 0.2, undefined],
                ['fp_circle', 0, 'solid'],
                ['fp_circle', 0.2, 'none'],
                ['fp_line', 0.2, undefined],
                ['fp_poly', 0, 'solid'],
                ['fp_poly', 0, 'solid'],
                ['fp_poly', 0.2, 'none']
            ]
        )
        assert.deepEqual(
            [...new Set(drawn.map(({ layer }) => layer))],
            ['F.Cu'],
            side
        )
    }
})

/** Verifies boards, where only copper with a net is a track or a zone. */
test('a board file keeps copper without a net inside of its footprint', () => {
    const model = parse([on('arc'), on('poly')])
    const { pcb_component_id: part } = model.find(
        (row) => row.type === 'pcb_component'
    )
    const wire = (x) => ({
        route_type: 'wire',
        x,
        y: 1,
        width: 1,
        layer: 'top'
    })
    const { entries } = CircuitJsonKicadProjectExporter.export([
        ...model,
        { type: 'source_net', source_net_id: 'net', name: 'FAKE' },
        {
            type: 'source_trace',
            source_trace_id: 'source',
            connected_source_port_ids: [],
            connected_source_net_ids: ['net']
        },
        {
            type: 'pcb_trace',
            pcb_trace_id: 'routed',
            source_trace_id: 'source',
            pcb_component_id: part,
            route: [wire(0), wire(3)]
        }
    ])
    const board = SExpressionParser.parse(
        new TextDecoder().decode(
            entries.find(({ path }) => path.endsWith('.kicad_pcb')).bytes
        )
    )
    const [arc, poly, ...others] = drawnCopper(child(board, 'footprint'))

    assert.equal(others.length, 0)
    assert.equal(arc.kind, 'fp_arc')
    assert.deepEqual(child(arc.node, 'mid').slice(1).map(Number), [0, -1])
    assert.equal(poly.kind, 'fp_poly')
    assert.equal(children(board, 'segment').length, 1)
    assert.equal(children(board, 'zone').length, 0)
})
