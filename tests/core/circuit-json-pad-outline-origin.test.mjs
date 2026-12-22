// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { CircuitJsonDocument } from 'circuitjson-toolkit'

import {
    CircuitJsonKicadProjectExporter,
    KicadParser
} from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const PLACE = { x: 20, y: 6 }
// An L, so that every turn and every mirrored drawing shows.
const OUTLINE = [
    [-1, -1],
    [3, -1],
    [3, 0],
    [1, 0],
    [1, 2],
    [-1, 2]
]

/**
 * Exports rows and reads the drilled pad of the KiCad board again.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {{ copper: number[][], hole: { width: number, height: number, angle: number } }} Pad as it lies in the KiCad file, whose `y` points down from the top of the sheet.
 */
function exported(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const read = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(new TextDecoder().decode(entry.bytes))
    )
    return drawn(read)
}

/**
 * Resolves the drilled pad of rows from KiCad, counted from its hole.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {{ copper: number[][], hole: { width: number, height: number, angle: number } }}
 */
function drawn(rows) {
    const pad = rows.find(
        (row) => row.type === 'pcb_plated_hole' && row.pad_outline
    )
    const round = (value) => Number(value.toFixed(5)) + 0
    const offset = { x: pad.hole_offset_x || 0, y: pad.hole_offset_y || 0 }
    const points = pad.pad_outline.map(({ x, y }) => [
        round(x - offset.x),
        round(y - offset.y)
    ])
    const start = points.indexOf(
        [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]
    )
    const loop = [...points.slice(start), ...points.slice(0, start)]
    return {
        copper: loop,
        hole: {
            width: pad.hole_width ?? pad.hole_diameter,
            height: pad.hole_height ?? pad.hole_diameter,
            angle: pad.hole_ccw_rotation ?? 0
        }
    }
}

/**
 * Builds an invented board with one drilled pad.
 * @param {string} software Program that the rows name.
 * @param {object} fields Fields of the drilled pad.
 * @returns {object[]}
 */
function board(software, fields) {
    return [
        { type: 'source_project_metadata', software_used_string: software },
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 15, y: 10 },
            width: 30,
            height: 20
        },
        { type: 'source_component', source_component_id: 's1', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'p1',
            source_component_id: 's1',
            center: { x: 18, y: 5 },
            layer: 'top',
            rotation: 0
        },
        {
            type: 'pcb_plated_hole',
            pcb_plated_hole_id: 'pad1',
            pcb_component_id: 'p1',
            shape: 'hole_with_polygon_pad',
            hole_shape: 'circle',
            hole_diameter: 0.8,
            ...PLACE,
            layers: ['top', 'bottom'],
            ...fields
        }
    ]
}

/**
 * Builds a KiCad board with one part whose drilled pad is an L.
 * @param {{ side?: 'F' | 'B', turn?: number, drill?: string }} [options] Side, angle, and hole of the pad.
 * @returns {string}
 */
function kicadBoard(options = {}) {
    const { side = 'F', turn = 0, drill = '(drill 0.8)' } = options
    const flip = side === 'B' ? -1 : 1
    const points = OUTLINE.map(([x, y]) => `(xy ${x} ${flip * y})`).join(' ')
    return `(kicad_pcb (version 20240108) (generator "made")
        (general (thickness 1.6)) (paper "A4")
        (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
        (net 0 "")
        (gr_rect (start 0 0) (end 40 30) (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
        (footprint "Made:L" (layer "${side}.Cu") (at 18 9 ${turn})
            (property "Reference" "U1" (at 0 -3 0) (layer "${side}.SilkS"))
            (pad "1" thru_hole custom (at 2 1 ${turn}) (size 0.9 0.9) ${drill}
                (layers "*.Cu" "*.Mask")
                (options (clearance outline) (anchor circle))
                (primitives (gr_poly (pts ${points}) (width 0) (fill yes))))))`
}

/**
 * Reads the rows of a KiCad board.
 * @param {string} text KiCad board.
 * @returns {object[]}
 */
function rowsOf(text) {
    return [
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(text)
        )
    ]
}

const points = (list) => list.map(([x, y]) => ({ x, y }))
const down = ([x, y]) => [x, 0 - y]

/**
 * Lets a loop begin where the reader of this file does.
 * @param {number[][]} list Points of a loop.
 * @returns {number[][]}
 */
function sorted(list) {
    const first = [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1])[0]
    const start = list.indexOf(first)
    return [...list.slice(start), ...list.slice(0, start)]
}

test('rows of KiCad boards state the outline of a drilled pad from its place', () => {
    const rows = rowsOf(kicadBoard())
    const pad = rows.find((row) => row.type === 'pcb_plated_hole')
    assert.deepEqual([pad.x, pad.y], [20, 10])
    assert.equal(pad.pad_outline_origin, 'position')
    assert.deepEqual(sorted(drawn(rows).copper), sorted(OUTLINE))
    assert.deepEqual(CircuitJsonDocument.validateModel(rows), [])
    // Reading the rows as a file changes nothing.
    assert.deepEqual(
        CircuitJsonDocument.normalizeModel(structuredClone(rows)).find(
            (row) => row.type === 'pcb_plated_hole'
        ).pad_outline,
        pad.pad_outline
    )
})

test('slots in pads with an outline need no angle that would turn the copper', () => {
    const upright = rowsOf(kicadBoard({ drill: '(drill oval 0.6 1.6)' })).find(
        (row) => row.type === 'pcb_plated_hole'
    )
    assert.equal(upright.hole_shape, 'pill')
    assert.deepEqual([upright.hole_width, upright.hole_height], [0.6, 1.6])
    assert.equal(upright.ccw_rotation, undefined)
    assert.equal(upright.hole_ccw_rotation, undefined)

    const slanted = rowsOf(
        kicadBoard({ drill: '(drill oval 1.6 0.6)', turn: 30 })
    ).find((row) => row.type === 'pcb_plated_hole')
    assert.equal(slanted.hole_shape, 'rotated_pill')
    assert.equal(slanted.ccw_rotation, undefined)
    assert.equal(slanted.hole_ccw_rotation, 30)
})

test('boards of other programs reach KiCad with the outline at its pad', () => {
    const plain = exported(board('tscircuit', { pad_outline: points(OUTLINE) }))
    assert.deepEqual(plain.copper, sorted(OUTLINE.map(down)))

    // `ccw_rotation` turns the outline together with the slot.
    const turned = exported(
        board('tscircuit', {
            hole_shape: 'pill',
            hole_width: 1.6,
            hole_height: 0.6,
            ccw_rotation: 90,
            pad_outline: points(OUTLINE)
        })
    )
    assert.deepEqual(
        turned.copper,
        sorted(OUTLINE.map(([x, y]) => down([0 - y, x])))
    )
    assert.deepEqual(turned.hole, { width: 0.6, height: 1.6, angle: 0 })
})

test('earlier rows of KiCad boards give the same KiCad board as new ones', () => {
    for (const side of ['F', 'B']) {
        for (const turn of [0, 30, 90]) {
            const rows = rowsOf(
                kicadBoard({ side, turn, drill: '(drill oval 1.6 0.6)' })
            )
            const earlier = rows.map((row) => {
                if (row.type !== 'pcb_plated_hole') return row
                const {
                    pad_outline_origin: origin,
                    hole_ccw_rotation: angle,
                    ...pad
                } = row
                assert.equal(origin, 'position')
                return {
                    ...pad,
                    ...(angle === undefined ? {} : { ccw_rotation: angle }),
                    pad_outline: row.pad_outline.map(({ x, y }) => ({
                        x: row.x + x,
                        y: row.y + y
                    }))
                }
            })
            const expected = drawn(rows)
            assert.deepEqual(exported(rows), expected, `${side} ${turn}`)
            assert.deepEqual(exported(earlier), expected, `${side} ${turn}`)
        }
    }
})
