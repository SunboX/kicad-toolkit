// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree
} from '../../src/legacy-parser.mjs'

/**
 * Names the software that wrote a document.
 * @param {string} software Name of the software.
 * @returns {object}
 */
function writtenBy(software) {
    return { type: 'source_project_metadata', software_used_string: software }
}

const WRITTEN_BY_TSCIRCUIT = writtenBy('@tscircuit/core@0.0.1')

/**
 * Exports rows and reads the KiCad sheet.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {Array}
 */
function sheetOf(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_sch'))
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/**
 * Returns the place of a node.
 * @param {Array} node KiCad node.
 * @returns {number[]}
 */
function placeOf(node) {
    const { x, y } = SExpressionTree.vec2(SExpressionTree.child(node, 'at'))
    return [x, y]
}

/**
 * Returns the places of the pins of the only symbol by their names.
 * @param {Array} sheet KiCad sheet.
 * @returns {Record<string, number[]>}
 */
function pinPlaces(sheet) {
    const [placed] = SExpressionTree.children(sheet, 'symbol')
    const [symbol] = SExpressionTree.children(
        SExpressionTree.child(sheet, 'lib_symbols'),
        'symbol'
    )
    const [x, y] = placeOf(placed)
    return Object.fromEntries(
        SExpressionTree.children(symbol, 'pin').map((pin) => {
            const [localX, localY] = placeOf(pin)
            return [
                SExpressionTree.textValue(SExpressionTree.child(pin, 'name')),
                [x + localX, y - localY]
            ]
        })
    )
}

/**
 * Returns the ends of all wires.
 * @param {Array} sheet KiCad sheet.
 * @returns {number[][][]}
 */
function wiresOf(sheet) {
    return SExpressionTree.children(sheet, 'wire').map((wire) =>
        SExpressionTree.children(SExpressionTree.child(wire, 'pts'), 'xy').map(
            (point) => point.slice(1).map(Number)
        )
    )
}

/**
 * Writes the ports of a box with a pin on every side.
 * @param {number} up Step upwards: 1 where `y` counts up, or -1.
 * @param {(side: string) => object} describe Further fields of a port.
 * @returns {object[]}
 */
function boxPorts(up, describe) {
    const steps = {
        left: [-1, 0],
        right: [1, 0],
        up: [0, up],
        down: [0, -up]
    }
    return Object.entries(steps).flatMap(([side, [x, y]], index) => [
        {
            type: 'source_port',
            source_port_id: 'pin_' + side,
            source_component_id: 'part',
            name: side,
            pin_number: index + 1
        },
        {
            type: 'schematic_port',
            schematic_port_id: 'drawn_' + side,
            schematic_component_id: 'drawn',
            source_port_id: 'pin_' + side,
            facing_direction: side,
            ...describe([x, y], side)
        }
    ])
}

const PART = {
    type: 'source_component',
    source_component_id: 'part',
    name: 'U1',
    ftype: 'simple_chip'
}

test('A sheet whose rows count y down keeps every place', () => {
    const sheet = sheetOf([
        PART,
        {
            type: 'schematic_component',
            schematic_component_id: 'drawn',
            source_component_id: 'part',
            center: { x: 80, y: 50 },
            size: { width: 0, height: 0 }
        },
        {
            type: 'schematic_rect',
            schematic_component_id: 'drawn',
            center: { x: 80, y: 50 },
            width: 5.08,
            height: 5.08
        },
        ...boxPorts(-1, ([x, y]) => ({
            center: { x: 80 + x * 2.54, y: 50 + y * 2.54 },
            pin_length: 2.54
        })),
        {
            type: 'schematic_trace',
            edges: [
                { from: { x: 60, y: 50 }, to: { x: 74.92, y: 50 } },
                { from: { x: 60, y: 50 }, to: { x: 60, y: 47.46 } }
            ]
        }
    ])

    assert.deepEqual(placeOf(SExpressionTree.child(sheet, 'symbol')), [80, 50])
    assert.deepEqual(pinPlaces(sheet), {
        left: [74.92, 50],
        right: [85.08, 50],
        up: [80, 44.92],
        down: [80, 55.08]
    })
    assert.deepEqual(wiresOf(sheet), [
        [
            [60, 50],
            [74.92, 50]
        ],
        [
            [60, 50],
            [60, 47.46]
        ]
    ])
})

test('A sheet whose rows count y up is turned upright', () => {
    // The ports stand at the outer ends of the pins, the way tscircuit writes
    // them, and the sides are the ones that a reader sees.
    const sheet = sheetOf([
        PART,
        {
            type: 'schematic_component',
            schematic_component_id: 'drawn',
            source_component_id: 'part',
            center: { x: 8, y: 5 },
            size: { width: 4, height: 4 },
            is_box_with_pins: true
        },
        ...boxPorts(1, ([x, y], side) => ({
            center: { x: 8 + x * 3, y: 5 + y * 3 },
            side_of_component: { up: 'top', down: 'bottom' }[side] || side,
            distance_from_component_edge: 1
        })),
        {
            type: 'schematic_trace',
            edges: [
                { from: { x: 8, y: 8 }, to: { x: 8, y: 9 } },
                { from: { x: 8, y: 9 }, to: { x: 12, y: 9 } }
            ]
        }
    ])

    assert.deepEqual(placeOf(SExpressionTree.child(sheet, 'symbol')), [8, -5])
    assert.deepEqual(pinPlaces(sheet), {
        left: [5, -5],
        right: [11, -5],
        up: [8, -8],
        down: [8, -2]
    })
    assert.deepEqual(wiresOf(sheet), [
        [
            [8, -8],
            [8, -9]
        ],
        [
            [8, -9],
            [12, -9]
        ]
    ])
})

/**
 * Tells whether the export turned the rows upright.
 * @param {object[]} rows Rows that tell the direction.
 * @returns {'down' | 'up'} Direction in which the export read `y`.
 */
function directionOf(rows) {
    const sheet = sheetOf([
        ...rows,
        {
            type: 'schematic_text',
            schematic_text_id: 'mark',
            text: 'MARK',
            position: { x: 5, y: 10 },
            anchor: 'center'
        }
    ])
    const mark = SExpressionTree.children(sheet, 'text').find(
        ([, text]) => text === 'MARK'
    )
    return placeOf(mark)[1] > 0 ? 'down' : 'up'
}

/**
 * Writes a symbol with one pin above or below its body.
 * @param {string} id Id of the symbol.
 * @param {string} side Named side of the pin.
 * @param {number} y Place of the pin against the middle of the symbol.
 * @param {object} [line] Fields that state the line of the pin.
 * @returns {object[]}
 */
function symbolWithPin(id, side, y, line = { pin_length: 1 }) {
    return [
        {
            type: 'schematic_component',
            schematic_component_id: id,
            center: { x: 0, y: 40 },
            size: { width: 2, height: 2 }
        },
        {
            type: 'schematic_port',
            schematic_component_id: id,
            center: { x: 0, y: 40 + y },
            facing_direction: side,
            ...line
        }
    ]
}

/**
 * Writes a label and the edge at which it is attached.
 * @param {string} side Attached edge.
 * @param {number} y Attached point against the middle of the label.
 * @returns {object}
 */
function labelAttachedAt(side, y) {
    return {
        type: 'schematic_net_label',
        text: 'NET',
        center: { x: 20, y: 20 },
        anchor_position: { x: 20, y: 20 + y },
        anchor_side: side
    }
}

/**
 * Writes a cell of a table.
 * @param {number} row Row of the cell.
 * @param {number} y Place of the cell.
 * @returns {object}
 */
function cell(row, y) {
    return {
        type: 'schematic_table_cell',
        schematic_table_id: 'table',
        start_row_index: row,
        end_row_index: row,
        center: { x: 60, y }
    }
}

test('The rows tell in which direction y counts', () => {
    const cases = [
        ['nothing tells it', 'down', []],
        ['a pin at the top', 'down', symbolWithPin('a', 'up', -3)],
        ['a pin at the top', 'up', symbolWithPin('a', 'up', 3)],
        ['a pin at the bottom', 'down', symbolWithPin('a', 'down', 3)],
        ['a pin at the bottom', 'up', symbolWithPin('a', 'down', -3)],
        ['a pin at the side', 'down', symbolWithPin('a', 'left', 3)],
        ['a pin without a line', 'down', symbolWithPin('a', 'up', 3, {})],
        [
            'the distance from the body',
            'up',
            symbolWithPin('a', 'up', 3, { distance_from_component_edge: 0.4 })
        ],
        ['a label under its net', 'down', [labelAttachedAt('top', -1)]],
        ['a label under its net', 'up', [labelAttachedAt('top', 1)]],
        // The toolkits state no attached point, only a side.
        ['a label at its net', 'down', [labelAttachedAt('top', 0)]],
        ['the rows of a table', 'down', [cell(0, 5), cell(1, 6), cell(2, 7)]],
        ['the rows of a table', 'up', [cell(2, 5), cell(1, 6), cell(0, 7)]],
        ['the software', 'up', [WRITTEN_BY_TSCIRCUIT]],
        ['other software', 'down', [writtenBy('made-up 1.0')]],
        [
            'a pin in rows of other software',
            'up',
            [writtenBy('made-up 1.0'), ...symbolWithPin('a', 'up', 3)]
        ]
    ]
    for (const [hint, direction, rows] of cases) {
        assert.equal(directionOf(rows), direction, `${hint}: ${direction}`)
    }
})

test('An unusual symbol does not outweigh the software that wrote it', () => {
    // The only pin of a part can face its own drawing.
    const [facingDown, facingUp] = [3, -3].map((y) =>
        symbolWithPin('a', 'up', y)
    )
    for (const software of ['kicad', 'Altium Designer']) {
        assert.equal(
            directionOf([writtenBy(software), ...facingDown]),
            'down',
            software
        )
    }
    assert.equal(directionOf([WRITTEN_BY_TSCIRCUIT, ...facingUp]), 'up')
})

test('One unusual symbol does not turn a sheet over', () => {
    const pins = (id, count, side, y) => [
        ...symbolWithPin(id, side, y),
        ...Array.from(
            { length: count - 1 },
            () => symbolWithPin(id, side, y)[1]
        )
    ]
    assert.equal(
        directionOf([
            ...pins('odd', 9, 'up', 3),
            ...pins('first', 1, 'up', -3),
            ...pins('second', 1, 'down', 3)
        ]),
        'down'
    )
})

test('The origin of a symbol is not taken for its middle', () => {
    // The symbol stands on its origin, so all pins lie above it.
    const origin = {
        type: 'schematic_component',
        schematic_component_id: 'a',
        center: { x: 0, y: 40 },
        size: { width: 0, height: 0 }
    }
    const port = (side, y) => ({
        type: 'schematic_port',
        schematic_component_id: 'a',
        center: { x: 0, y },
        facing_direction: side,
        pin_length: 1
    })
    assert.equal(
        directionOf([origin, port('up', 20), port('down', 30)]),
        'down'
    )
    assert.equal(directionOf([origin, port('down', 50), port('up', 60)]), 'up')
})
