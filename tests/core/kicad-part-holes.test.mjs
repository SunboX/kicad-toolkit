// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { ProjectLoader } from '../../src/project.mjs'
import { KicadPlainSvgRenderer } from '../../src/extensions.mjs'
import { FakeBoardEdge as Edge } from '../helpers/FakeBoardEdge.mjs'

const BOARD = Edge.rect(0, 0, 60, 40)

/**
 * Writes a pad.
 * @param {number} x X coordinate.
 * @param {number} y Y coordinate.
 * @returns {string}
 */
const pad = (x, y) =>
    `(pad "1" smd rect (at ${x} ${y}) (size 1 1) (layers "F.Cu"))`

/**
 * Reads the boards of a file as an app gets them.
 * @param {string[]} rows Pieces of the edge and parts.
 * @returns {Promise<{ size: number[], cutouts: number }[]>} Size and number of cutouts of each board.
 */
async function boards(rows) {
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
    const { model } = documents[0]
    return model
        .filter(({ type }) => type === 'pcb_board')
        .map(({ width, height, pcb_board_id: id }) => ({
            size: [width, height].map((value) => Number(value.toFixed(2))),
            cutouts: model.filter(
                (row) => row.type === 'pcb_cutout' && row.pcb_board_id === id
            ).length
        }))
}

/**
 * Tells which places the drawing shows as board.
 * @param {string[]} rows Pieces of the edge and parts.
 * @param {number[][]} places Places.
 * @returns {boolean[]}
 */
function drawn(rows, places) {
    const { isBoard } = Edge.drawn(
        KicadPlainSvgRenderer.renderPcb(Edge.document(rows))
    )
    return places.map(([x, y]) => isBoard(x, y))
}

test('slots of a part beside the board are no boards', async () => {
    const rows = [
        BOARD,
        Edge.part([...Edge.slot(0, 0, 4, 2), pad(0, 3)], 80, 10)
    ]

    assert.deepEqual(await boards(rows), [{ size: [60, 40], cutouts: 0 }])
    assert.deepEqual(
        drawn(rows, [
            [30, 20],
            [80, 10]
        ]),
        [true, false]
    )
})

test('slots of a part within a cutout are no boards', async () => {
    const rows = [
        BOARD,
        Edge.rect(5, 5, 30, 30),
        Edge.part([...Edge.slot(0, 0, 4, 2), pad(0, 3)], 15, 15)
    ]

    assert.deepEqual(await boards(rows), [{ size: [60, 40], cutouts: 1 }])
    assert.deepEqual(
        drawn(rows, [
            [2, 2],
            [15, 15],
            [15, 20]
        ]),
        [true, false, false]
    )
})

test('several outlines of a part are holes, also without pads', async () => {
    const slots = [...Edge.slot(-5, 0, 4, 2), ...Edge.slot(5, 0, 4, 2)]

    assert.deepEqual(await boards([BOARD, Edge.part(slots, 20, 20)]), [
        { size: [60, 40], cutouts: 2 }
    ])
    assert.deepEqual(await boards([BOARD, Edge.part(slots, 90, 20)]), [
        { size: [60, 40], cutouts: 0 }
    ])
})

test('a file whose edge consists of holes of parts gets a board around all', async () => {
    const rows = [
        Edge.part(
            [
                ...Edge.slot(-5, 0, 4, 2),
                ...Edge.slot(5, 0, 4, 2),
                pad(-20, -10),
                pad(20, 10)
            ],
            50,
            50
        )
    ]

    const [board, ...others] = await boards(rows)
    assert.deepEqual(others, [])
    assert.equal(board.cutouts, 2)
    assert.ok(board.size[0] >= 41 && board.size[1] >= 21)
    assert.deepEqual(
        drawn(rows, [
            [50, 50],
            [35, 55],
            [45, 50],
            [55, 50]
        ]),
        [true, true, false, false]
    )
})

test('the only outline of a file is its board, also with a pad beside it', async () => {
    const outline = Edge.rect(-10, -5, 10, 5)
    const cutout = Edge.circle(5, 0, 2)

    assert.deepEqual(
        await boards([Edge.part([outline, cutout, pad(20, 0)], 50, 20)]),
        [{ size: [20, 10], cutouts: 1 }]
    )
    // Beside the edge of a board it is a hole again.
    assert.deepEqual(
        await boards([BOARD, Edge.part([outline, cutout, pad(20, 0)], 90, 20)]),
        [{ size: [60, 40], cutouts: 0 }]
    )
})

test('an outline around all pads of a part is a board', async () => {
    const outline = Edge.rect(-10, -5, 10, 5)
    for (const pads of [
        [],
        [pad(0, 0)],
        // A pad may reach beyond the edge.
        [pad(0, 0), pad(10.2, 0)]
    ]) {
        const part = Edge.part([outline, ...pads], 90, 20)
        assert.deepEqual(await boards([part]), [{ size: [20, 10], cutouts: 0 }])
        assert.equal((await boards([BOARD, part])).length, 2)
    }

    const withCutout = Edge.part(
        [outline, Edge.circle(5, 0, 2), pad(-5, 0)],
        90,
        20
    )
    assert.deepEqual(await boards([withCutout]), [
        { size: [20, 10], cutouts: 1 }
    ])
})

test('a part can bring along one side of the board and a slot', async () => {
    const [side, ...others] = Edge.ring([
        [0, 0],
        [60, 0],
        [60, 40],
        [0, 40]
    ])
    const part = Edge.part(
        [side, ...Edge.slot(20, 10, 4, 2), pad(20, 14)],
        0,
        0
    )

    assert.deepEqual(await boards([...others, part]), [
        { size: [60, 40], cutouts: 1 }
    ])
})

test('a slot of a part takes the edge of the board away', async () => {
    const rows = [
        BOARD,
        Edge.part([...Edge.slot(0, 0, 10, 4), pad(-8, 0)], 60, 20)
    ]

    assert.deepEqual(await boards(rows), [{ size: [60, 40], cutouts: 1 }])
    assert.deepEqual(
        drawn(rows, [
            [54, 20],
            [57, 20],
            [63, 20],
            [59, 23]
        ]),
        [true, false, false, true]
    )
})

test('a hole that repeats the edge of the board leaves it', async () => {
    const part = Edge.part(
        [Edge.rect(0, 0, 60, 40), Edge.circle(10, 10, 2), pad(80, 0)],
        0,
        0
    )

    assert.deepEqual(await boards([part, BOARD]), [
        { size: [60, 40], cutouts: 1 }
    ])
})

test('what a ring of a part leaves in its middle is a board', async () => {
    const ring = [
        Edge.rect(-10, -10, 10, 10),
        Edge.rect(-5, -5, 5, 5),
        pad(0, 15)
    ]

    assert.deepEqual(await boards([BOARD, Edge.part(ring, 20, 20)]), [
        { size: [60, 40], cutouts: 1 },
        { size: [10, 10], cutouts: 0 }
    ])
    // Beside the board there is nothing to leave.
    assert.deepEqual(await boards([BOARD, Edge.part(ring, 90, 20)]), [
        { size: [60, 40], cutouts: 0 }
    ])
})
