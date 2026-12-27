// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import { KicadPcbDashedStroke } from '../../src/core/kicad/KicadPcbDashedStroke.mjs'
import { KicadPlainSvgRenderer } from '../../src/ui/KicadPlainSvgRenderer.mjs'
import { FakeBoardEdge } from '../helpers/FakeBoardEdge.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'
import { FakeOwnShapePad } from '../helpers/FakeOwnShapePad.mjs'
import { RoundBox } from '../helpers/RoundBox.mjs'

const BOX = [10, 20, 20, 25]

/**
 * Writes a rectangle.
 * @param {number[]} corners First X and Y, second X and Y.
 * @param {string} radius Node with the radius, or nothing.
 * @param {{ kind?: string, layer?: string, style?: string, fill?: string }} [options] Node name, layer, line style, and fill.
 * @returns {string}
 */
function rectangle([x1, y1, x2, y2], radius, options = {}) {
    const { kind = 'gr_rect', layer = 'F.SilkS' } = options
    const { style = 'solid', fill = 'no' } = options
    return `(${kind} (start ${x1} ${y1}) (end ${x2} ${y2}) ${radius}
        (stroke (width 0.2) (type ${style})) (fill ${fill}) (layer "${layer}"))`
}

/**
 * Writes a part that holds the given nodes. It lies at 40, 30.
 * @param {string} nodes Nodes of the part.
 * @param {{ turn?: number, side?: 'F' | 'B' }} [options] Angle and side.
 * @returns {string}
 */
function part(nodes, { turn = 0, side = 'F' } = {}) {
    return `(footprint "Made:Round" (layer "${side}.Cu") (at 40 30 ${turn})
        (property "Reference" "U1" (at 0 -4 ${turn}) (layer "${side}.SilkS"))
        ${nodes})`
}

/**
 * Reads the last drawing of a made-up board.
 * @param {string} nodes Nodes of the board.
 * @returns {object}
 */
function drawing(nodes) {
    return KicadParser.parseArrayBufferToRendererModel(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes))
    ).pcb.kicadBoard.drawings.at(-1)
}

/**
 * Reads the CircuitJSON rows of a made-up board.
 * @param {string} nodes Nodes of the board.
 * @returns {object[]}
 */
function rows(nodes) {
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes))
    )
}

test('rectangles have the round corners that the file states', () => {
    for (const radius of [0.1, 1, 2.5]) {
        const { type, points } = drawing(
            rectangle(BOX, `(radius ${radius})`, { fill: 'yes' })
        )
        assert.equal(type, 'polygon')
        new RoundBox(BOX, radius).check(points)
    }
})

test('round corners reach at most to the middle of the shorter side', () => {
    const [left, top, right, bottom] = BOX
    for (const corners of [
        [left, top, right, bottom],
        [right, top, left, bottom],
        [right, bottom, left, top],
        [left, bottom, right, top]
    ]) {
        const { points } = drawing(rectangle(corners, '(radius 9)'))
        new RoundBox(BOX, 2.5).check(points)
        // The straight ends are the middles of both shorter sides.
        const xs = points.map(({ x }) => x)
        assert.deepEqual([Math.min(...xs), Math.max(...xs)], [left, right])
    }
})

test('rectangles without a radius keep the corners as the file states them', () => {
    for (const radius of ['', '(radius 0)', '(radius -1)']) {
        const { points, sides } = drawing(
            rectangle([20, 25, 10, 20], radius, { style: 'dash' })
        )
        assert.deepEqual(points, [
            { x: 20, y: 25 },
            { x: 10, y: 25 },
            { x: 10, y: 20 },
            { x: 20, y: 20 }
        ])
        assert.equal(sides, undefined)
    }
})

test('round corners turn with their part', () => {
    const corners = [-2, -1, 6, 3]
    for (const side of ['F', 'B']) {
        for (const turn of [0, 90, 180, 270, 30, 217.5]) {
            const { points } = drawing(
                part(
                    rectangle(corners, '(radius 1.5)', {
                        kind: 'fp_rect',
                        layer: `${side}.SilkS`
                    }),
                    { side, turn }
                )
            )
            new RoundBox(corners, 1.5, { x: 40, y: 30, turn }).check(points)
        }
    }
})

test('the edge of a board and its cutouts have round corners', () => {
    const model = FakeBoardEdge.document([
        FakeBoardEdge.rect(10, 20, 70, 60, 8),
        FakeBoardEdge.rect(25, 32, 55, 48, 5)
    ])
    const { segments, cutouts } = model.pcb.boardOutline
    const inMillimeters = ({ x, y }) => ({ x: x * 0.0254, y: y * 0.0254 })
    new RoundBox([10, 20, 70, 60], 8).check(
        segments.map(({ x1, y1 }) => inMillimeters({ x: x1, y: y1 }))
    )
    assert.equal(cutouts.length, 1)
    new RoundBox([25, 32, 55, 48], 5).check(
        cutouts[0].points.map(inMillimeters)
    )

    const { isBoard } = FakeBoardEdge.drawn(
        KicadPlainSvgRenderer.renderPcb(model, { side: 'front' })
    )
    // Outside and inside of a round corner, first of the board, then of the cutout.
    assert.deepEqual(
        [
            [11, 21],
            [14, 24],
            [26, 33],
            [28, 35]
        ].map(([x, y]) => isBoard(x, y)),
        [false, true, true, false]
    )
})

test('pads of an own shape have round corners', () => {
    const { customPrimitives } = FakeOwnShapePad.read(
        '(gr_rect (start -2 -1) (end 2 1) (radius 0.6) (width 0) (fill yes))'
    ).pcb.kicadBoard.pads[0]

    new RoundBox([-2, -1, 2, 1], 0.6).check(customPrimitives[0].points)
})

test('CircuitJSON keeps round corners on every layer', () => {
    for (const [layer, type] of [
        ['F.SilkS', 'pcb_silkscreen_path'],
        ['F.Fab', 'pcb_fabrication_note_path'],
        ['F.CrtYd', 'pcb_courtyard_polygon'],
        ['F.Cu', 'pcb_trace']
    ]) {
        for (const turn of [0, 30]) {
            const shape = rectangle([-5, -2, 5, 2], '(radius 1)', {
                kind: 'fp_rect',
                layer
            })
            const row = rows(part(shape, { turn })).find(
                (element) => element.type === type
            )
            new RoundBox([-5, -2, 5, 2], 1, { x: 40, y: 30, turn }).check(
                row.route || row.points
            )
        }
    }
})

test('exported boards keep round corners without the radius of KiCad 10', () => {
    const { entries } = CircuitJsonKicadProjectExporter.export(
        KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            new TextEncoder().encode(`(kicad_pcb (version 20260206)
                ${FakeBoardEdge.rect(10, 20, 70, 60, 8)})`).buffer
        ),
        { projectName: 'made' }
    )
    const { child, children } = SExpressionTree
    const board = SExpressionParser.parse(
        new TextDecoder().decode(
            entries.find(({ path }) => path.endsWith('.kicad_pcb')).bytes
        )
    )
    const pieces = ['gr_line', 'gr_arc', 'gr_poly', 'gr_rect']
        .flatMap((name) => children(board, name))
        .filter((node) => child(node, 'layer')?.[1] === 'Edge.Cuts')
    assert.ok(pieces.length >= 8)
    const ends = pieces.flatMap((piece) =>
        ['start', 'mid', 'end'].flatMap((name) => {
            const place = child(piece, name)
            return place ? [{ x: Number(place[1]), y: Number(place[2]) }] : []
        })
    )
    const left = Math.min(...ends.map(({ x }) => x))
    const top = Math.min(...ends.map(({ y }) => y))
    const box = new RoundBox([left, top, left + 60, top + 40], 8)
    assert.ok(ends.every((end) => box.distance(end) < 0.001))
    assert.ok(pieces.every((piece) => !child(piece, 'radius')))
})

test('dashes follow round corners, which start the pattern anew', () => {
    const shape = drawing(rectangle(BOX, '(radius 1)', { style: 'dash' }))
    const pieces = KicadPcbDashedStroke.pieces(shape)
    const box = new RoundBox(BOX, 1)

    // KiCad draws one dash along each corner, three along each long side, and
    // one along each short side, clockwise from the upper left corner.
    assert.equal(
        pieces.map(({ type }) => type[0]).join(''),
        'a' + 'lll' + 'a' + 'l' + 'a' + 'lll' + 'a' + 'l'
    )
    assert.deepEqual(
        pieces
            .filter(({ type }) => type === 'arc')
            .map(({ start }) => [start.x, start.y].map((at) => +at.toFixed(6))),
        [
            [10, 21],
            [19, 20],
            [20, 24],
            [11, 25]
        ]
    )
    for (const { start, mid, end, points, sides } of pieces) {
        assert.ok(box.distance(start) < 1e-6)
        assert.ok(box.distance(end) < 1e-6)
        assert.ok(!mid || box.distance(mid) < 1e-6)
        assert.deepEqual([points, sides], [undefined, undefined])
    }
})

test('dashes run through two corners without a side between them', () => {
    /**
     * Lists the sides that a dashed line runs along.
     * @param {number[]} corners First X and Y, second X and Y.
     * @returns {string[]}
     */
    const sides = (corners) =>
        drawing(rectangle(corners, '(radius 9)', { style: 'dash' })).sides.map(
            ({ type, start, end }) =>
                [type, start.x, start.y, end.x, end.y].join(' ')
        )

    assert.deepEqual(sides([10, 20, 20, 25]), [
        'arc 12.5 25 12.5 20',
        'line 12.5 20 17.5 20',
        'arc 17.5 20 17.5 25',
        'line 17.5 25 12.5 25'
    ])
    assert.deepEqual(sides([10, 20, 15, 30]), [
        'arc 10 22.5 15 22.5',
        'line 15 22.5 15 27.5',
        'arc 15 27.5 10 27.5',
        'line 10 27.5 10 22.5'
    ])
    assert.deepEqual(sides([10, 20, 15, 25]), [
        'arc 12.5 25 12.5 20',
        'arc 12.5 20 12.5 25'
    ])
})

test('dashes in a slanted part follow the short lines of a polygon', () => {
    const shape = (turn) =>
        drawing(
            part(
                rectangle([-5, -2, 5, 2], '(radius 1)', {
                    kind: 'fp_rect',
                    style: 'dash'
                }),
                { turn }
            )
        )
    assert.equal(shape(90).sides.length, 8)
    assert.equal(shape(30).sides, undefined)
    const box = new RoundBox([-5, -2, 5, 2], 1, { x: 40, y: 30, turn: 30 })
    for (const { type, start, end } of KicadPcbDashedStroke.pieces(shape(30))) {
        assert.equal(type, 'line')
        assert.ok(box.distance(start) < 0.0055)
        assert.ok(box.distance(end) < 0.0055)
    }
})
