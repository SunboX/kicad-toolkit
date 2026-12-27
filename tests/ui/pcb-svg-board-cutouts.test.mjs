// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadPcbRenderOutlineAdapter,
    KicadPlainSvgRenderer
} from '../../src/extensions.mjs'
import { FakeBoardEdge as Edge } from '../helpers/FakeBoardEdge.mjs'

const BOARD = [
    [0, 0],
    [40, 0],
    [40, 30],
    [0, 30]
]

/**
 * Draws a board and tells which places show board. A page may join the pieces
 * of the edge before it asks for the drawing, which must not matter.
 * @param {string[]} rows Pieces of the edge.
 * @param {{ board: number[][], none: number[][] }} places Places on the board and beside it.
 * @returns {{ tags: string[], path: string }} Drawn board.
 */
function checkBoard(rows, { board, none }) {
    const document = Edge.document(rows)
    const [drawn, joined] = [
        document,
        KicadPcbRenderOutlineAdapter.apply(document)
    ].map((model) => {
        const result = Edge.drawn(KicadPlainSvgRenderer.renderPcb(model))
        assert.equal(result.tags.length, 1)
        assert.match(result.tags[0], /^<path /u)
        for (const [x, y] of board) {
            assert.ok(result.isBoard(x, y), `board at ${x}, ${y}`)
        }
        for (const [x, y] of none) {
            assert.ok(!result.isBoard(x, y), `no board at ${x}, ${y}`)
        }
        return result
    })
    assert.equal(joined.path, drawn.path)
    return drawn
}

test('a slot within the edge of a board is cut out', () => {
    const places = {
        board: [
            [1, 1],
            [39, 29],
            [14.4, 13.4],
            [20, 17.6]
        ],
        none: [
            [20, 15],
            [14.4, 15],
            [25.6, 15],
            [-1, 15],
            [41, 15]
        ]
    }

    checkBoard([...Edge.ring(BOARD), ...Edge.slot(20, 15, 12, 5)], places)
    checkBoard([...Edge.slot(20, 15, 12, 5), ...Edge.ring(BOARD)], places)
    checkBoard([Edge.rect(0, 0, 40, 30), ...Edge.slot(20, 15, 12, 5)], places)
})

test('circles, rectangles, and curves cut the board as well', () => {
    checkBoard(
        [
            Edge.rect(0, 0, 40, 30),
            Edge.circle(8, 8, 3),
            Edge.rect(14, 5, 20, 11),
            Edge.line(26, 6, 34, 6),
            Edge.curve([
                [34, 6],
                [34, 14],
                [26, 14],
                [26, 6]
            ])
        ],
        {
            board: [
                [8, 11.2],
                [13, 8],
                // Control points of a curve lie beside it.
                [30, 12.5],
                [27, 11.5]
            ],
            none: [
                [8, 8],
                [10.9, 8],
                [17, 8],
                [30, 11.8],
                [30, 7]
            ]
        }
    )
})

test('a round board is drawn round', () => {
    const places = {
        board: [
            [20, 0.2],
            [6, 6],
            [39.8, 20]
        ],
        none: [
            [5, 5],
            [20, 20],
            [35, 35]
        ]
    }

    checkBoard([Edge.circle(20, 20, 20), Edge.circle(20, 20, 4)], places)
    checkBoard(
        [
            Edge.arc([0, 20], [20, 0], [40, 20]),
            Edge.arc([0, 20], [20, 40], [40, 20]),
            Edge.circle(20, 20, 4)
        ],
        places
    )
    // One arc that all but closes is a circle, too.
    checkBoard(
        [Edge.arc([0, 20], [40, 20], [0, 20.004]), Edge.circle(20, 20, 4)],
        places
    )
})

test('parts cut the board where they stand', () => {
    checkBoard(
        [
            ...Edge.ring(BOARD),
            Edge.part(Edge.slot(0, 0, 10, 2), 20, 15, 90),
            Edge.part([Edge.circle(2, 0, 1)], 5, 5)
        ],
        {
            board: [
                [16, 15],
                [5, 5]
            ],
            none: [
                [20, 11],
                [20, 19],
                [7, 5]
            ]
        }
    )
})

test('a board within a cutout and boards side by side are drawn', () => {
    checkBoard(
        [
            ...Edge.ring(BOARD),
            Edge.circle(20, 15, 10),
            Edge.circle(20, 15, 6),
            Edge.rect(18, 13, 22, 17),
            ...Edge.ring(BOARD.map(([x, y]) => [x + 50, y])),
            Edge.circle(70, 15, 5)
        ],
        {
            board: [
                [1, 1],
                [20, 10],
                [51, 1],
                [70, 21]
            ],
            none: [
                [20, 7],
                [20, 15],
                [45, 15],
                [70, 15]
            ]
        }
    )
})

test('gaps of the edge do not turn the board into a rectangle', () => {
    const places = {
        board: [
            [1, 1],
            [39, 29]
        ],
        none: [
            [-2, 15],
            [20, 15],
            [42, 15]
        ]
    }

    for (const gap of [0.005, 0.02, 0.3]) {
        const { path } = checkBoard(
            [...Edge.ring(BOARD, gap), ...Edge.slot(20, 15, 12, 5)],
            places
        )
        assert.equal(path.match(/Z/gu).length, 2, `${gap} mm`)
    }

    // No line is drawn across a larger gap, wherever the first piece lies.
    const [top, right, bottom, left] = Edge.ring(BOARD)
    for (const rows of [
        [bottom, left, top],
        [left, top, bottom],
        [top, bottom, left]
    ]) {
        const { path } = checkBoard(
            [...rows, ...Edge.slot(20, 15, 12, 5)],
            places
        )
        assert.equal(path.match(/Z/gu).length, 1)
        assert.doesNotMatch(path, /40 30 L 40 0|40 0 L 40 30/u)
    }
    assert.match(right, /start 40 0/u)
})

test('loose lines and repeated edges leave the board as it is', () => {
    const slot = Edge.slot(20, 15, 12, 5)
    const places = {
        board: [
            [1, 1],
            [39, 29],
            [9, 20]
        ],
        none: [
            [20, 15],
            [-2, 15]
        ]
    }
    const lines = Edge.ring(BOARD)
    const turned = Edge.ring([...BOARD].reverse())

    const loose = [Edge.line(0, 30, 10, 20), Edge.line(40, 0, 45, 5)]
    for (const rows of [
        [...loose, ...lines, ...slot],
        [...slot, ...lines, ...loose]
    ]) {
        const { path } = checkBoard(rows, places)
        // What is in the file is drawn, too.
        assert.match(path, / M 0 30 L 10 20 M 40 0 L 45 5$/u)
    }

    checkBoard([...lines, ...lines, ...slot, ...slot], places)
    checkBoard([...lines, ...turned, ...slot], places)
    checkBoard([...lines.flatMap((line) => [line, line]), ...slot], places)
    checkBoard([...lines, ...slot, Edge.part(lines, 0, 0)], places)
    checkBoard([...lines, ...slot, Edge.rect(0, 0, 40, 30)], places)
})

test('a line that divides a board does not hide a half of it', () => {
    checkBoard([Edge.line(0, 0, 40, 30), ...Edge.ring(BOARD)], {
        board: [
            [30, 5],
            [10, 25]
        ],
        none: [[45, 15]]
    })
})

test('only shapes cut the board', () => {
    const { path } = checkBoard([...Edge.ring(BOARD), ...Edge.notes()], {
        board: [
            [20, 15],
            [15, 7],
            [10, 20]
        ],
        none: [[45, 20]]
    })

    assert.equal(path, 'M 0 0 L 40 0 L 40 30 L 0 30 L 0 0 Z')
})

test('a round board with a flat side is shown whole', () => {
    // The long arc reaches further up and down than any of its three points.
    const svg = KicadPlainSvgRenderer.renderPcb(
        Edge.document([
            Edge.arc([80, 10], [0, 50], [80, 90]),
            Edge.line(80, 90, 80, 10)
        ])
    )
    const [x, y, width, height] = svg
        .match(/viewBox="([^"]+)"/u)[1]
        .split(' ')
        .map(Number)

    assert.deepEqual(
        [x, y, x + width, y + height].map(Math.round),
        [-4, -4, 84, 104]
    )
    const { isBoard } = Edge.drawn(svg)
    assert.ok(isBoard(50, 0.1) && isBoard(50, 99.9) && isBoard(79, 50))
    assert.ok(!isBoard(50, -0.1) && !isBoard(50, 100.1) && !isBoard(81, 50))
})

test('an edge that surrounds nothing leaves the rectangle around all', () => {
    for (const rows of [
        [Edge.line(0, 0, 40, 0)],
        [Edge.line(0, 0, 40, 0), Edge.line(0, 30, 40, 30)]
    ]) {
        const { tags } = Edge.drawn(
            KicadPlainSvgRenderer.renderPcb(Edge.document(rows))
        )

        assert.equal(tags.length, 1)
        assert.match(tags[0], /^<rect .+ x="-4" y="-4" width="48"/u)
    }
})

test('a board without cutouts needs no fill rule', () => {
    const rows = [
        Edge.line(0, 0, 40, 0),
        Edge.line(0, 30, 40, 30),
        Edge.arc([40, 0], [55, 15], [40, 30]),
        Edge.line(0, 30, 0, 0)
    ]
    const { tags, path } = checkBoard(rows, { board: [[54, 15]], none: [] })

    assert.equal(path, 'M 0 0 L 40 0 A 15 15 0 0 1 40 30 L 0 30 L 0 0 Z')
    assert.doesNotMatch(tags[0], /fill-rule/u)

    const rectangle = checkBoard([Edge.rect(0, 0, 40, 30)], {
        board: [[1, 1]],
        none: []
    })
    assert.equal(rectangle.path, 'M 0 0 L 40 0 L 40 30 L 0 30 Z')
    assert.doesNotMatch(rectangle.tags[0], /fill-rule/u)
})

test('joining the edge for a page keeps all of its shapes', () => {
    const document = Edge.document([
        Edge.circle(8, 8, 3),
        ...Edge.ring(BOARD, 0.2),
        ...Edge.notes(),
        Edge.rect(14, 5, 20, 11),
        ...Edge.slot(20, 20, 12, 5)
    ])
    const { outlines } =
        KicadPcbRenderOutlineAdapter.apply(document).pcb.kicadBoard

    assert.deepEqual(outlines.map(({ type }) => type).sort(), [
        ...['arc', 'arc', 'circle', 'dimension'],
        ...Array(6).fill('line'),
        'polygon'
    ])
    // The lines around the board meet, over gaps of 0.2 mm.
    const lines = outlines.filter(({ start }) => [0, 30].includes(start?.y))
    assert.equal(lines.length, 4)
    lines.forEach(({ start }, index) => {
        assert.deepEqual(start, lines.at(index - 1).end)
    })

    const empty = Edge.document([])
    assert.equal(KicadPcbRenderOutlineAdapter.apply(empty), empty)
})
