// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const { child, children } = SExpressionTree
const MODEL = `(model "made/part.step"
    (offset (xyz 0.5 1.25 0.1)) (scale (xyz 1 1 2)) (rotate (xyz 10 20 30)))`

/**
 * Exports rows and returns the first footprint of the KiCad board.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {Array}
 */
function footprintOf(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    return child(
        SExpressionParser.parse(new TextDecoder().decode(entry.bytes)),
        'footprint'
    )
}

/**
 * Reads a made-up board and exports its rows again.
 * @param {object} options Options of the made-up part.
 * @returns {Array} Footprint node.
 */
function partBack(options) {
    return footprintOf([
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(FakeKicadBoard.withPart(options))
        )
    ])
}

/**
 * Returns the three numbers of a model field.
 * @param {Array} footprint Footprint node.
 * @param {string} field Field name.
 * @returns {number[]}
 */
function modelField(footprint, field) {
    return FakeKicadBoard.numbers(
        child(child(child(footprint, 'model'), field), 'xyz')
    )
}

/**
 * Builds rows of CircuitJSON with a 3D model.
 * @param {object} part Fields of the PCB component.
 * @param {object} model Fields of the 3D row.
 * @returns {object[]}
 */
function rowsWithModel(part, model) {
    return [
        { type: 'source_component', source_component_id: 's1', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'p1',
            source_component_id: 's1',
            center: { x: 10, y: 20 },
            layer: 'top',
            rotation: 0,
            ...part
        },
        {
            type: 'cad_component',
            cad_component_id: 'c1',
            pcb_component_id: 'p1',
            source_component_id: 's1',
            model_step_url: 'made/part.step',
            ...model
        }
    ]
}

for (const [side, turn] of [
    ['F', 0],
    ['F', 135],
    ['B', 0],
    ['B', 30]
]) {
    test(`a 3D model keeps its place in a footprint on ${side}.Cu turned by ${turn}`, () => {
        const part = partBack({ side, turn, parts: MODEL })

        assert.deepEqual(modelField(part, 'offset'), [0.5, 1.25, 0.1])
        assert.deepEqual(modelField(part, 'rotate'), [10, 20, 30])
        assert.deepEqual(modelField(part, 'scale'), [1, 1, 2])
    })
}

test('a model that turns with its part has no turn of its own', () => {
    const part = footprintOf(
        rowsWithModel(
            { rotation: 90 },
            {
                position: { x: 10, y: 21, z: 0 },
                rotation: { x: 0, y: 0, z: 90 }
            }
        )
    )

    // One millimeter up on the board is one to the right in the footprint.
    assert.deepEqual(modelField(part, 'offset'), [1, 0, 0])
    assert.deepEqual(modelField(part, 'rotate'), [0, 0, 0])
})

test('the scale of a 3D model stays, whichever way the board counts', () => {
    const scale = { x: 1, y: 2, z: 0.5 }
    for (const software of ['kicad', 'Altium Designer', '@tscircuit/core']) {
        const part = footprintOf([
            { type: 'source_project_metadata', software_used_string: software },
            ...rowsWithModel({}, { scale })
        ])
        assert.deepEqual(modelField(part, 'scale'), [1, 2, 0.5], software)
    }
})

test('fields of a part keep their places, sizes, and sides', () => {
    for (const [side, turn] of [
        ['F', 30],
        ['B', 30],
        ['B', 180]
    ]) {
        const part = partBack({ side, turn })
        const field = (name) =>
            children(part, 'property').find((node) => node[1] === name)
        const reference = field('Reference')
        const [x, y, angle] = FakeKicadBoard.numbers(child(reference, 'at'))
        const effects = child(reference, 'effects')

        assert.deepEqual([x, y], [0, -4])
        // KiCad keeps texts upright, so half a turn changes nothing.
        assert.equal(((angle % 180) + 180) % 180, turn % 180)
        assert.equal(child(reference, 'layer')[1], `${side}.SilkS`)
        assert.deepEqual(
            FakeKicadBoard.numbers(child(child(effects, 'font'), 'size')),
            [1.2, 0.8]
        )
        assert.equal(
            (child(effects, 'justify') || []).includes('mirror'),
            side === 'B'
        )
        assert.equal(field('Value')[2], 'MADE')
        assert.equal(children(part, 'fp_text').length, 0)
    }
})

test('drawn lines of a turned bottom part keep their places in the footprint', () => {
    const lines = children(partBack({ side: 'B', turn: 135 }), 'fp_line')

    assert.deepEqual(
        lines.map((node) => [
            FakeKicadBoard.numbers(child(node, 'start')),
            FakeKicadBoard.numbers(child(node, 'end')),
            child(node, 'layer')[1]
        ]),
        [[[-2, -1], [2, -1.4], 'B.SilkS']]
    )
})

test('filled shapes stay filled and open ones stay open', () => {
    const shape = (fill, x) =>
        `(fp_poly (pts (xy ${x} 0) (xy ${x + 1} 0) (xy ${x} 1))
            (stroke (width 0.1) (type solid)) (fill ${fill}) (layer "F.SilkS"))`
    const polygons = children(
        partBack({ parts: shape('solid', 0) + shape('none', 2) }),
        'fp_poly'
    )

    assert.deepEqual(
        polygons.map((node) => child(node, 'fill')[1]),
        ['solid', 'none']
    )
})
