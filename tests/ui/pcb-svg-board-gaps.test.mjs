// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadPcbRenderOutlineAdapter,
    KicadPlainSvgRenderer
} from '../../src/extensions.mjs'
import { FakeBoardEdge as Edge } from '../helpers/FakeBoardEdge.mjs'

/**
 * Draws a board and checks what it shows, also with the edge joined for a page.
 * @param {string[]} rows Pieces of the edge.
 * @param {(x: number, y: number) => boolean} expected Tells where board is.
 * @param {number[]} [size] Width and height of the checked area.
 * @returns {string} Path of the board.
 */
function check(rows, expected, [width, height] = [100, 50]) {
    const model = Edge.document(rows)
    const [path, joined] = [
        model,
        KicadPcbRenderOutlineAdapter.apply(model)
    ].map((document) => {
        const board = Edge.drawn(KicadPlainSvgRenderer.renderPcb(document))
        assert.equal(board.tags.length, 1)
        // The odd steps keep the places off the lines.
        for (let x = -4.37; x < width; x += 1.13) {
            for (let y = -4.41; y < height; y += 1.17) {
                assert.equal(
                    board.isBoard(x, y),
                    expected(x, y),
                    `${x.toFixed(2)}, ${y.toFixed(2)}`
                )
            }
        }
        return board.path
    })
    assert.equal(joined, path)
    return path
}

/**
 * Tells whether a point is within a rectangle.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @param {number[]} box Smallest and largest coordinates.
 * @returns {boolean}
 */
const within = (x, y, [x1, y1, x2, y2]) => x > x1 && x < x2 && y > y1 && y < y2

const LEFT = [0, 0, 40, 40]
const RIGHT = [50, 0, 90, 40]

test('the gap between two boards stays empty where a slot crosses it', () => {
    const slot = [30, 10, 60, 14]
    const path = check(
        [LEFT, RIGHT, slot].map((box) => Edge.rect(...box)),
        (x, y) =>
            (within(x, y, LEFT) || within(x, y, RIGHT)) && !within(x, y, slot)
    )

    // The area in the gap is drawn once more, along lines that are there.
    assert.equal(path.match(/M/gu).length, 4)
    assert.ok(path.endsWith('M 40 10 L 40 14 L 50 14 L 50 10 L 40 10'))
})

test('a round slot across the edge of a board leaves nothing beside it', () => {
    check(
        [Edge.rect(...LEFT), ...Edge.slot(40, 20, 16, 6)],
        (x, y) =>
            within(x, y, LEFT) &&
            Math.hypot(x - Math.min(45, Math.max(35, x)), y - 20) > 3
    )
})

test('a circle across a corner leaves nothing beside the board', () => {
    check(
        [Edge.rect(...LEFT), Edge.circle(40, 40, 8)],
        (x, y) => within(x, y, LEFT) && Math.hypot(x - 40, y - 40) > 8
    )
})

test('cutouts that cross each other are cut out as a whole', () => {
    const [wide, high] = [
        [10, 10, 30, 14],
        [18, 5, 22, 25]
    ]
    check(
        [LEFT, wide, high].map((box) => Edge.rect(...box)),
        (x, y) =>
            within(x, y, LEFT) && !within(x, y, wide) && !within(x, y, high)
    )
})

test('a slot along an edge that two boards share is cut out', () => {
    const slot = [30, 10, 50, 14]
    const right = [40, 0, 80, 40]
    check(
        [LEFT, right, slot].map((box) => Edge.rect(...box)),
        (x, y) =>
            (within(x, y, LEFT) || within(x, y, right)) && !within(x, y, slot)
    )
})

test('contours that do not meet are drawn as they are', () => {
    const path = check(
        [
            Edge.rect(...LEFT),
            Edge.rect(10, 10, 30, 30),
            Edge.rect(15, 15, 25, 25),
            Edge.rect(...RIGHT)
        ],
        (x, y) =>
            (within(x, y, LEFT) && !within(x, y, [10, 10, 30, 30])) ||
            within(x, y, [15, 15, 25, 25]) ||
            within(x, y, RIGHT)
    )

    assert.equal(path.match(/M/gu).length, 4)
})

test('many cutouts are drawn once each', () => {
    const rows = [
        Edge.rect(0, 0, 200, 200),
        ...Array.from({ length: 400 }, (_, index) =>
            Edge.slot(
                8 + (index % 20) * 9.5,
                8 + Math.floor(index / 20) * 9.5,
                4,
                1
            )
        ).flat()
    ]
    const { path } = Edge.drawn(
        KicadPlainSvgRenderer.renderPcb(Edge.document(rows))
    )

    assert.equal(path.match(/M/gu).length, 401)
})
