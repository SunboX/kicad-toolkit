// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadPlainSvgRenderer } from '../../src/extensions.mjs'
import { PcbScene3dBuilder } from '../../src/legacy-scene3d.mjs'
import { ProjectLoader } from '../../src/project.mjs'
import { FakeBoardEdge as Edge } from '../helpers/FakeBoardEdge.mjs'

const MM_PER_MIL = 0.0254

/**
 * Writes a pad.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {string}
 */
const pad = (x, y) =>
    `(pad "1" smd rect (at ${x} ${y}) (size 2 2) (layers "F.Cu"))`

/** Two pads that reach from 39 to 71 and from 19 to 41 millimeters. */
const PADS = [pad(-15, -10), pad(15, 10)]
const AROUND_PADS = [35, 15, 75, 45]

/** Files whose edge surrounds nothing, with the corners of the board that stands in. */
const FILES = {
    'no edge': [[Edge.part(PADS, 55, 30)], AROUND_PADS],
    'only slots of a part': [
        [
            Edge.part(
                [...Edge.slot(-5, 0, 4, 2), ...Edge.slot(5, 0, 4, 2), ...PADS],
                55,
                30
            )
        ],
        AROUND_PADS
    ],
    'a slot at the border': [
        [
            Edge.part(
                [
                    ...Edge.slot(-14, 0, 4, 2),
                    ...Edge.slot(14, 0, 4, 2),
                    ...PADS
                ],
                55,
                30
            )
        ],
        AROUND_PADS
    ],
    'a loose line': [
        [Edge.line(10, 10, 50, 10), Edge.part(PADS, 55, 30)],
        [6, 6, 54, 14]
    ],
    'two lines in a row': [
        [
            Edge.line(10, 10, 30, 10),
            Edge.line(30, 10, 50, 10),
            Edge.part(PADS, 55, 30)
        ],
        [6, 6, 54, 14]
    ]
}

/**
 * Measures the box around points.
 * @param {number[][]} points Points.
 * @returns {number[]} Smallest and largest coordinates.
 */
function box(points) {
    const [xs, ys] = [0, 1].map((axis) => points.map((point) => point[axis]))
    return [
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys)
    ].map((value) => Number(value.toFixed(3)) + 0)
}

/**
 * Measures the board of the drawing.
 * @param {object} document Document model.
 * @returns {number[]}
 */
function drawnBox(document) {
    const [tag] = Edge.drawn(KicadPlainSvgRenderer.renderPcb(document)).tags
    const [, outline] = tag.match(/ d="([^"]*?)Z/u) || []
    if (outline) {
        const numbers = outline.match(/-?[\d.]+/gu).map(Number)
        return box(
            numbers.flatMap((x, index) =>
                index % 2 ? [] : [[x, numbers[index + 1]]]
            )
        )
    }

    const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) =>
        Number(tag.match(new RegExp(` ${name}="([^"]*)"`, 'u'))[1])
    )
    return box([
        [x, y],
        [x + width, y + height]
    ])
}

for (const [name, [rows, expected]] of Object.entries(FILES)) {
    test(`all views share the board of a file with ${name}`, async () => {
        const document = Edge.document(rows)
        assert.deepEqual(drawnBox(document), expected)

        const { board } = PcbScene3dBuilder.build(document)
        const mm = (value) => value * MM_PER_MIL
        assert.deepEqual(
            box(board.segments.map(({ x1, y1 }) => [mm(x1), mm(y1)])),
            expected
        )
        assert.deepEqual(
            box([
                [mm(board.minX), mm(board.minY)],
                [
                    mm(board.minX + board.widthMil),
                    mm(board.minY + board.heightMil)
                ]
            ]),
            expected
        )

        const { documents } = await ProjectLoader.loadAsync(
            [
                {
                    name: 'board.kicad_pcb',
                    data: new TextEncoder().encode(
                        `(kicad_pcb (version 20241229) ${rows.join('\n')})`
                    )
                }
            ],
            { worker: false }
        )
        const boards = documents[0].model.filter(
            ({ type }) => type === 'pcb_board'
        )
        assert.equal(boards.length, 1)
        assert.deepEqual(
            [boards[0].width, boards[0].height].map((value) =>
                Number(value.toFixed(3))
            ),
            [expected[2] - expected[0], expected[3] - expected[1]]
        )
    })
}

test('a board with an edge keeps its size', () => {
    const document = Edge.document([
        Edge.rect(0, 0, 60, 40),
        Edge.part(PADS, 100, 30)
    ])

    assert.deepEqual(drawnBox(document), [0, 0, 60, 40])
    const { widthMil, heightMil } = document.pcb.boardOutline
    assert.deepEqual(
        [widthMil, heightMil].map((value) => Math.round(value * MM_PER_MIL)),
        [60, 40]
    )
})

test('a shape without any area is no board', () => {
    const { boardOutline, boardPieces } = Edge.document([
        Edge.rect(0, 0, 60, 40),
        Edge.line(80, 10, 90, 10),
        Edge.line(90, 10, 80, 10),
        Edge.rect(80, 20, 90, 20)
    ]).pcb

    assert.equal(boardPieces?.length || 1, 1)
    assert.equal(boardOutline.segments.length, 4)
    assert.equal(boardOutline.cutouts.length, 0)
})
