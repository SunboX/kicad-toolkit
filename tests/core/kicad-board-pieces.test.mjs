// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser
} from '../../src/legacy-parser.mjs'
import { ProjectLoader } from '../../src/project.mjs'
import { FakeBoardEdge as Edge } from '../helpers/FakeBoardEdge.mjs'

/**
 * Computes the area within points.
 * @param {{ x: number, y: number }[]} points Points.
 * @returns {number}
 */
function area(points) {
    return Math.abs(
        points.reduce((sum, { x, y }, index) => {
            const next = points[(index + 1) % points.length]
            return sum + (x * next.y - next.x * y) / 2
        }, 0)
    )
}

/**
 * Reads the rows of a board with the given edge.
 * @param {string[]} edge Pieces of the edge.
 * @returns {Promise<object[]>}
 */
async function readRows(edge) {
    const { documents } = await ProjectLoader.loadAsync(
        [
            {
                name: 'board.kicad_pcb',
                data: new TextEncoder().encode(
                    `(kicad_pcb (version 20241229) ${edge.join('\n')})`
                )
            }
        ],
        { worker: false }
    )
    return documents[0].model
}

/**
 * Lists the areas of all boards and of the cutouts that belong to them.
 * @param {object[]} rows Rows of a document.
 * @returns {[number, number[]][]} Rounded areas in square millimeters.
 */
function boardAreas(rows) {
    const cutouts = rows.filter(({ type }) => type === 'pcb_cutout')
    return rows
        .filter(({ type }) => type === 'pcb_board')
        .map((board) => [
            Math.round(area(board.outline)),
            cutouts
                .filter((cutout) => cutout.pcb_board_id === board.pcb_board_id)
                .map(({ points }) => Math.round(area(points)))
        ])
}

const MAIN = Edge.rect(0, 0, 40, 30)

test('outlines beside each other are boards of their own', async () => {
    const rows = await readRows([
        Edge.rect(50, 0, 70, 30),
        MAIN,
        Edge.rect(10, 10, 20, 20),
        Edge.rect(55, 5, 60, 10)
    ])

    assert.deepEqual(boardAreas(rows), [
        [1200, [100]],
        [600, [25]]
    ])
    const boards = rows.filter(({ type }) => type === 'pcb_board')
    assert.equal(new Set(boards.map((row) => row.pcb_board_id)).size, 2)
    assert.deepEqual(
        boards.map(({ width, height }) => [width, height].map(Math.round)),
        [
            [40, 30],
            [20, 30]
        ]
    )
    assert.equal(Math.round(boards[1].center.x - boards[0].center.x), 40)
    const cutouts = rows.filter(({ type }) => type === 'pcb_cutout')
    assert.equal(new Set(cutouts.map((row) => row.pcb_cutout_id)).size, 2)
})

test('an island within a cutout is a board, however deep it lies', async () => {
    const rows = await readRows([
        Edge.rect(0, 0, 80, 80),
        Edge.rect(10, 10, 70, 70),
        Edge.rect(20, 20, 60, 60),
        Edge.rect(30, 30, 50, 50),
        Edge.rect(35, 35, 45, 45)
    ])

    assert.deepEqual(boardAreas(rows), [
        [6400, [3600]],
        [1600, [400]],
        [100, []]
    ])
})

test('a board in the corner of another one is no cutout', async () => {
    // The bounds of the corner surround the small board, its edge does not.
    const corner = Edge.ring([
        [0, 0],
        [60, 0],
        [60, 10],
        [10, 10],
        [10, 60],
        [0, 60]
    ])

    assert.deepEqual(
        boardAreas(await readRows([...corner, Edge.rect(20, 20, 50, 50)])),
        [
            [1100, []],
            [900, []]
        ]
    )
})

test('boards that share an edge stay apart', async () => {
    for (const second of [
        Edge.rect(40, 0, 60, 30),
        Edge.rect(40, 5, 60, 15),
        Edge.rect(39.995, 5, 59.995, 15)
    ]) {
        const areas = boardAreas(await readRows([MAIN, second]))
        assert.equal(areas.length, 2)
        assert.deepEqual(
            areas.map(([, cutouts]) => cutouts),
            [[], []]
        )
    }
})

test('whatever crosses an edge is cut out of every board it reaches', async () => {
    const slot = Edge.rect(35, 10, 50, 14)
    const cross = Edge.rect(20, -5, 22, 35)

    assert.deepEqual(boardAreas(await readRows([MAIN, cross])), [[1200, [80]]])
    assert.deepEqual(
        boardAreas(await readRows([MAIN, Edge.rect(44, 0, 60, 30), slot])),
        [
            [1200, [60]],
            [480, [60]]
        ]
    )
})

test('cutouts that overlap or touch each other remain cutouts', async () => {
    const rows = await readRows([
        MAIN,
        Edge.rect(5, 5, 20, 15),
        Edge.rect(15, 10, 25, 20),
        Edge.rect(25, 10, 30, 15),
        Edge.rect(35, 5, 40, 10)
    ])

    assert.deepEqual(boardAreas(rows), [[1200, [150, 100, 25, 25]]])
})

test('loose lines beside a board do not become one', async () => {
    const loose = [
        Edge.line(50, 0, 60, 0),
        Edge.line(60, 0, 60, 10),
        Edge.line(60, 10, 55, 20)
    ]
    const rows = await readRows([MAIN, ...loose])

    assert.equal(rows.filter(({ type }) => type === 'pcb_board').length, 1)
})

test('the native model lists the boards only when there are several', () => {
    const single = Edge.document([MAIN, Edge.circle(20, 15, 3)]).pcb
    assert.equal('boardPieces' in single, false)
    assert.equal(single.boardOutline.cutouts.length, 1)

    const { boardOutline, boardPieces } = Edge.document([
        MAIN,
        Edge.circle(20, 15, 3),
        Edge.rect(50, 0, 70, 40)
    ]).pcb
    assert.deepEqual(
        [boardOutline.widthMil, boardOutline.heightMil].map((value) =>
            Math.round(value * 0.0254)
        ),
        [70, 40]
    )
    assert.equal(boardOutline.cutouts.length, 1)
    assert.deepEqual(boardPieces[0].segments, boardOutline.segments)
    assert.deepEqual(
        boardPieces.map(({ minX, widthMil, cutouts }) => [
            Math.round(minX * 0.0254),
            Math.round(widthMil * 0.0254),
            cutouts.length
        ]),
        [
            [0, 40, 1],
            [50, 20, 0]
        ]
    )
})

test('exports to KiCad keep every board', async () => {
    const rows = await readRows([
        MAIN,
        Edge.rect(10, 10, 20, 20),
        Edge.rect(50, 0, 70, 30)
    ])
    const { entries } = CircuitJsonKicadProjectExporter.export(rows)
    const file = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const text = new TextDecoder().decode(file.bytes)
    const reopened = KicadParser.parseArrayBufferToRendererModel(
        'again.kicad_pcb',
        new TextEncoder().encode(text).buffer
    ).pcb

    assert.deepEqual(
        reopened.boardPieces.map(({ segments, cutouts }) => [
            Math.round(
                area(segments.map(({ x1, y1 }) => ({ x: x1, y: y1 }))) *
                    0.0254 ** 2
            ),
            cutouts.length
        ]),
        [
            [1200, 1],
            [600, 0]
        ]
    )
    const ids = [...text.matchAll(/\(uuid "?([^")]+)/gu)].map(([, id]) => id)
    assert.equal(new Set(ids).size, ids.length)
})
