// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/legacy-parser.mjs'

/**
 * Writes a line of the board edge.
 * @param {number} x1 First X coordinate.
 * @param {number} y1 First Y coordinate.
 * @param {number} x2 Second X coordinate.
 * @param {number} y2 Second Y coordinate.
 * @returns {string}
 */
function line(x1, y1, x2, y2) {
    return `(gr_line (start ${x1} ${y1}) (end ${x2} ${y2})
        (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))`
}

/**
 * Writes the lines of a closed or open shape.
 * @param {number[][]} points Corners.
 * @param {number} [gap] Distance by which every line starts too far right.
 * @returns {string[]}
 */
function ring(points, gap = 0) {
    return points.map(([x, y], index) =>
        line(x + gap, y, ...points[(index + 1) % points.length])
    )
}

/**
 * Reads the edge of a board.
 * @param {string[]} rows Pieces of the edge.
 * @returns {{ edge: number[][], cutouts: number[][][] }} Corners in millimeters.
 */
function readEdge(rows) {
    const { pcb } = KicadParser.parseArrayBufferToRendererModel(
        'board.kicad_pcb',
        new TextEncoder().encode(
            `(kicad_pcb (version 20241229) ${rows.join('\n')})`
        ).buffer
    )
    const place = (x, y) => [x, y].map((mil) => +(mil * 0.0254).toFixed(4))
    return {
        edge: pcb.boardOutline.segments.map(({ x1, y1 }) => place(x1, y1)),
        cutouts: pcb.boardOutline.cutouts.map(({ points }) =>
            points.map(({ x, y }) => place(x, y))
        )
    }
}

/**
 * Computes the area within a shape.
 * @param {number[][]} points Corners.
 * @returns {number}
 */
function area(points) {
    return Math.abs(
        points.reduce((sum, [x, y], index) => {
            const [nextX, nextY] = points[(index + 1) % points.length]
            return sum + (x * nextY - nextX * y) / 2
        }, 0)
    )
}

const BOARD = [
    [0, 0],
    [40, 0],
    [40, 12],
    [35, 12],
    [35, 18],
    [40, 18],
    [40, 30],
    [0, 30]
]
const HOLE = [
    [10, 10],
    [20, 10],
    [20, 20],
    [10, 20]
]

test('gaps that KiCad closes keep the notch and the cutout of a board', () => {
    for (const gap of [0, 0.0009, 0.005, 0.01]) {
        const { edge, cutouts } = readEdge([
            ...ring(BOARD, gap),
            ...ring(HOLE, gap)
        ])

        assert.equal(edge.length, 8, `${gap} mm`)
        assert.ok(Math.abs(area(edge) - 1170) < 0.7, `${gap} mm`)
        assert.equal(cutouts.length, 1, `${gap} mm`)
        // The last point repeats the first one, without a tiny piece before.
        assert.equal(cutouts[0].length, 5, `${gap} mm`)
        assert.deepEqual(cutouts[0][4], cutouts[0][0], `${gap} mm`)
        assert.ok(Math.abs(area(cutouts[0]) - 100) < 0.2, `${gap} mm`)
    }
})

test('an arc joins the next line over a gap as well', () => {
    const { edge, cutouts } = readEdge([
        line(0, 0, 40, 0),
        `(gr_arc (start 40.0009 0) (mid 45 5) (end 40 10)
            (stroke (width 0.1) (type solid)) (layer "Edge.Cuts"))`,
        line(0, 10, 40.0006, 10.0006),
        line(0, 10, 0, 0)
    ])

    assert.deepEqual(cutouts, [])
    assert.ok(Math.abs(area(edge) - 400 - 12.5 * Math.PI) < 0.3)
})

test('larger gaps stay open, as in KiCad', () => {
    const { edge } = readEdge(ring(BOARD, 0.011))

    assert.notEqual(edge.length, 8)
})

test('a piece goes on with the nearest end', () => {
    // Two cutouts whose corners are closer to each other than a gap may be.
    const near = HOLE.map(([x, y]) => [x + 10.004, y + 10.004])
    const { cutouts } = readEdge([
        ...ring(BOARD),
        ...ring(HOLE).toReversed(),
        ...ring(near)
    ])

    assert.deepEqual(
        cutouts.map((cutout) => Math.round(area(cutout))),
        [100, 100]
    )
})

test('a piece shorter than a gap does not end a cutout', () => {
    const [first, ...rest] = HOLE
    const { cutouts } = readEdge([
        line(...first, 10.004, 10),
        ...ring(BOARD),
        ...ring([[10.004, 10], ...rest, first]).slice(0, 4)
    ])

    assert.equal(cutouts.length, 1)
    assert.ok(Math.abs(area(cutouts[0]) - 100) < 0.1)
})
