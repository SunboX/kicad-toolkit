// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { FakeBoardEdge as Edge } from '../helpers/FakeBoardEdge.mjs'

const BOARD = [
    [0, 0],
    [40, 0],
    [40, 30],
    [0, 30]
]
const HOLE = [
    [10, 10],
    [20, 10],
    [20, 20],
    [10, 20]
]

/**
 * Reads the outline that 3D views and exports take.
 * @param {string[]} rows Pieces of the edge.
 * @returns {{ edge: number, cutouts: number[], box: number[] }} Areas in square millimeters and the stated place and size in millimeters.
 */
function readOutline(rows) {
    const { boardOutline } = Edge.document(rows).pcb
    const { minX, minY, widthMil, heightMil } = boardOutline
    const area = (points) =>
        Math.abs(
            points.reduce((sum, { x, y }, index) => {
                const next = points[(index + 1) % points.length]
                return sum + (x * next.y - next.x * y) / 2
            }, 0)
        ) *
        0.0254 ** 2
    return {
        edge: area(
            boardOutline.segments.map(({ x1, y1 }) => ({ x: x1, y: y1 }))
        ),
        cutouts: boardOutline.cutouts.map(({ points }) => area(points)),
        box: [minX, minY, widthMil, heightMil].map(
            (value) => +(value * 0.0254).toFixed(3)
        )
    }
}

/**
 * Checks the areas of an outline.
 * @param {string[]} rows Pieces of the edge.
 * @param {number} edge Expected area within the edge.
 * @param {number[]} [cutouts] Expected areas of the cutouts.
 * @returns {void}
 */
function checkAreas(rows, edge, cutouts = []) {
    const outline = readOutline(rows)
    const text = JSON.stringify(outline)
    assert.ok(Math.abs(outline.edge - edge) < 0.5, text)
    assert.equal(outline.cutouts.length, cutouts.length, text)
    outline.cutouts.forEach((cutout, index) => {
        assert.ok(Math.abs(cutout - cutouts[index]) < 0.5, text)
    })
}

test('an open edge keeps the whole board, wherever its first piece lies', () => {
    const [top, , bottom, left] = Edge.ring(BOARD)
    const shortened = Edge.line(40, 2, 40, 30)

    for (const rows of [
        [top, bottom, left],
        [bottom, left, top],
        [left, top, bottom],
        [top, shortened, bottom, left],
        [bottom, top, shortened, left]
    ]) {
        checkAreas([...rows, ...Edge.ring(HOLE)], 1200, [100])
    }
})

test('loose lines do not take the place of the edge', () => {
    const loose = [
        Edge.line(0, 30, 10, 25),
        Edge.line(40, 0, 45, 0),
        Edge.line(5, 5, 8, 5)
    ]

    checkAreas([...loose, ...Edge.ring(BOARD), ...Edge.ring(HOLE)], 1200, [100])
    checkAreas([...Edge.ring(HOLE), ...Edge.ring(BOARD), ...loose], 1200, [100])
})

test('repeated edges are no cutouts', () => {
    const lines = Edge.ring(BOARD)
    const hole = Edge.ring(HOLE)

    for (const again of [
        [...lines, ...hole],
        [...Edge.ring([...BOARD].reverse()), ...hole],
        [Edge.rect(0, 0, 40, 30), Edge.rect(10, 10, 20, 20)],
        [Edge.part([...lines, ...hole], 0, 0)],
        [Edge.part([Edge.rect(-20, -15, 20, 15)], 20, 15, 180)]
    ]) {
        checkAreas([...lines, ...hole, ...again], 1200, [100])
        checkAreas([...again, ...lines, ...hole], 1200, [100])
    }
})

test('cutouts of the same size at other places all count', () => {
    const triangle = [
        [22, 5],
        [30, 5],
        [30, 15]
    ]
    const turned = [
        [22, 5.5],
        [22, 15.5],
        [30, 15.5]
    ]

    checkAreas(
        [
            ...Edge.ring(BOARD),
            ...Edge.ring(HOLE),
            ...Edge.ring(HOLE.map(([x, y]) => [x, y + 0.2]).reverse()).slice(4),
            ...Edge.ring(triangle),
            ...Edge.ring(turned),
            Edge.circle(35, 8, 2),
            Edge.circle(35, 13, 2)
        ],
        1200,
        [100, 40, 40, 12.5, 12.5]
    )
})

test('a cutout follows a curve, not its control points', () => {
    checkAreas(
        [
            ...Edge.ring(BOARD),
            Edge.line(26, 6, 34, 6),
            Edge.curve([
                [34, 6],
                [34, 14],
                [26, 14],
                [26, 6]
            ])
        ],
        1200,
        [38.4]
    )
})

test('a board is as large as its edge reaches', () => {
    // The long arc reaches further up and down than any of its three points.
    assert.deepEqual(
        readOutline([
            Edge.arc([80, 10], [0, 50], [80, 90]),
            Edge.line(80, 90, 80, 10)
        ]).box,
        [0, 0, 80, 100]
    )
    // An arc back to its start is a circle.
    assert.deepEqual(
        readOutline([Edge.arc([0, 20], [40, 20], [0, 20])]).box,
        [0, 0, 40, 40]
    )
    // The control points of a curve lie beside it.
    assert.deepEqual(
        readOutline([
            Edge.curve([
                [40, 0],
                [60, 0],
                [60, 30],
                [40, 30]
            ]),
            Edge.line(40, 30, 0, 30),
            Edge.line(0, 30, 0, 0),
            Edge.line(0, 0, 40, 0)
        ]).box,
        [0, 0, 55, 30]
    )
    // Round corners end where the straight sides go on.
    assert.deepEqual(
        readOutline([
            Edge.line(0, 0, 35, 0),
            Edge.arc([35, 0], [38.535534, 1.464466], [40, 5]),
            Edge.line(40, 5, 40, 30),
            Edge.line(40, 30, 0, 30),
            Edge.line(0, 30, 0, 0)
        ]).box,
        [0, 0, 40, 30]
    )
})

test('drawings that do not cut the board do not change its size', () => {
    const rows = [...Edge.ring(BOARD), ...Edge.ring(HOLE)]

    assert.deepEqual(readOutline([...rows, ...Edge.notes()]), readOutline(rows))
    assert.deepEqual(readOutline(rows).box, [0, 0, 40, 30])
})
