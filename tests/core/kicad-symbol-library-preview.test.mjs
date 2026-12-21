// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonKicadProjectExporter } from '../../src/core/kicad/CircuitJsonKicadProjectExporter.mjs'
import { KicadParser } from '../../src/core/kicad/KicadParser.mjs'
import { KicadSymbolLibraryParser } from '../../src/core/kicad/KicadSymbolLibraryParser.mjs'

const EFFECTS = '(effects (font (size 1.27 1.27)))'

/**
 * Builds one fake library pin.
 * @param {string} number Pin number.
 * @param {string} name Pin name.
 * @param {[number, number, number]} at Connection point and rotation.
 * @param {string} [extra] Additional tokens.
 * @returns {string}
 */
function pin(number, name, at, extra = '') {
    return (
        `(pin passive line (at ${at.join(' ')}) (length 2) ${extra} ` +
        `(name "${name}" ${EFFECTS}) (number "${number}" ${EFFECTS}))`
    )
}

/**
 * Builds one fake library symbol with a square body and a pin on every side.
 * @param {string} name Symbol name.
 * @param {{ options?: string, pins?: string, properties?: string, body?: string }} [content] Symbol options, pins, further properties, and another body.
 * @returns {string}
 */
function symbol(name, content = {}) {
    const pins =
        content.pins ??
        [
            pin('1', 'WEST', [-4, 0, 0]),
            pin('2', 'EAST', [4, 0, 180]),
            pin('3', 'SOUTH', [0, -4, 90]),
            pin('4', 'NORTH', [0, 4, 270])
        ].join('\n')
    const body =
        content.body ??
        `(rectangle (start -2 2) (end 2 -2)
            (stroke (width 0) (type default)) (fill (type background)))`
    return `
        (symbol "${name}" ${content.options ?? ''}
            (property "Reference" "U" (at 0 6 0) ${EFFECTS})
            (property "Value" "${name}" (at 0 -6 0) ${EFFECTS})
            ${content.properties ?? ''}
            (symbol "${name}_0_1" ${body})
            (symbol "${name}_1_1" ${pins}))`
}

/**
 * Converts fake library symbols to CircuitJSON rows.
 * @param {...string} symbols Symbol sources.
 * @returns {object[]}
 */
function preview(...symbols) {
    return KicadParser.parseArrayBuffer(
        'Fake.kicad_sym',
        new TextEncoder().encode(
            `(kicad_symbol_lib (version 20231120) (generator "fake") ${symbols.join('\n')})`
        )
    )
}

/**
 * Selects rows of one type.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} type Row type.
 * @returns {object[]}
 */
function ofType(rows, type) {
    return rows.filter((row) => row.type === type)
}

/**
 * Returns the visible pin labels of one symbol in pin order.
 * @param {{ options?: string, pins?: string }} content Symbol options and pins.
 * @returns {string[]}
 */
function labels(content) {
    return ofType(preview(symbol('PART', content)), 'schematic_port').map(
        (port) => port.display_pin_label
    )
}

/**
 * Returns the area around the rows of one schematic component.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} componentId Schematic component id.
 * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
 */
function drawnArea(rows, componentId) {
    const points = rows
        .filter((row) => row.schematic_component_id === componentId)
        .flatMap((row) => {
            if (row.type === 'schematic_line') {
                return [
                    { x: row.x1, y: row.y1 },
                    { x: row.x2, y: row.y2 }
                ]
            }
            return [row.center ?? row.position]
        })
    return {
        minX: Math.min(...points.map((point) => point.x)),
        maxX: Math.max(...points.map((point) => point.x)),
        minY: Math.min(...points.map((point) => point.y)),
        maxY: Math.max(...points.map((point) => point.y))
    }
}

test('library preview pins reach the symbol body on every side', () => {
    const rows = preview(symbol('PART'))
    const ports = ofType(rows, 'schematic_port')
    const lines = ofType(rows, 'schematic_line')

    assert.deepEqual(
        ports.map((port) => [port.side_of_component, port.facing_direction]),
        [
            ['left', 'left'],
            ['right', 'right'],
            ['bottom', 'down'],
            ['top', 'up']
        ]
    )
    assert.deepEqual(
        lines.map((line) => [line.x1, line.y1, line.x2, line.y2]),
        [
            [-4, 0, -2, 0],
            [4, 0, 2, 0],
            [0, -4, 0, -2],
            [0, 4, 0, 2]
        ]
    )
})

test('library preview shows the pin texts KiCad shows', () => {
    const pins = [pin('1', 'IN', [-4, 0, 0]), pin('2', '~', [4, 0, 180])].join(
        ''
    )

    assert.deepEqual(labels({ pins }), ['IN', '2'])
    assert.deepEqual(labels({ pins, options: '(pin_names hide)' }), ['1', '2'])
    assert.deepEqual(
        labels({ pins, options: '(pin_names (offset 0) (hide yes))' }),
        ['1', '2']
    )
    assert.deepEqual(labels({ pins, options: '(pin_names (hide no))' }), [
        'IN',
        '2'
    ])
    assert.deepEqual(labels({ pins, options: '(pin_numbers hide)' }), [
        'IN',
        ''
    ])
    assert.deepEqual(
        labels({ pins, options: '(pin_numbers hide) (pin_names hide)' }),
        ['', '']
    )
})

test('library preview leaves hidden pins out of the drawing', () => {
    const rows = preview(
        symbol('PART', {
            pins:
                pin('1', 'IN', [-4, 0, 0]) +
                pin('2', 'SUBSTRATE', [4, 0, 180], '(hide yes)')
        })
    )

    assert.equal(ofType(rows, 'schematic_line').length, 1)
    assert.deepEqual(
        ofType(rows, 'schematic_port').map((port) => port.display_pin_label),
        ['IN', '']
    )
    // The name stays available as data.
    assert.deepEqual(
        ofType(rows, 'source_port').map((port) => port.name),
        ['IN', 'SUBSTRATE']
    )
})

test('library preview shows only the properties KiCad shows', () => {
    const font = '(font (size 1.27 1.27))'
    const texts = (hide, effects) =>
        ofType(
            preview(
                symbol('PART', {
                    properties: `(property "Footprint" "FAKE_PAD" (at 0 0 0)
                        ${hide} (effects ${font} ${effects}))`
                })
            ),
            'schematic_text'
        ).map((row) => row.text)

    // The flag moved from a token in the effects to a node of the property.
    assert.deepEqual(texts('', 'hide'), ['U', 'PART'])
    assert.deepEqual(texts('', '(hide yes)'), ['U', 'PART'])
    assert.deepEqual(texts('(hide yes)', ''), ['U', 'PART'])
    assert.deepEqual(texts('(hide no)', ''), ['U', 'PART', 'FAKE_PAD'])
    assert.deepEqual(texts('', ''), ['U', 'PART', 'FAKE_PAD'])
})

test('library preview keeps the size and alignment of property texts', () => {
    const rows = preview(
        symbol('PART', {
            properties: [
                '(property "A" "PLAIN" (at 9 1 0) (effects (font (size 2 2))))',
                '(property "B" "LEFT" (at 9 2 0) (effects (justify left)))',
                '(property "C" "CORNER" (at 9 3 90) (effects (justify right bottom)))'
            ].join('')
        })
    )

    assert.deepEqual(
        ofType(rows, 'schematic_text')
            .slice(2)
            .map(({ text, anchor, font_size, rotation }) => [
                text,
                anchor,
                font_size,
                rotation
            ]),
        [
            ['PLAIN', 'center', 2, 0],
            ['LEFT', 'center_left', 1.27, 0],
            ['CORNER', 'bottom_right', 1.27, 90]
        ]
    )
})

test('library symbols keep clear of the texts beside them', () => {
    const name = 'A_LONG_NAME_BESIDE_THE_SYMBOL'
    const rows = preview(
        symbol('PART_0', {
            properties: `(property "Note" "${name}" (at 5 0 0)
                (effects (font (size 1.27 1.27)) (justify left)))`
        }),
        symbol('PART_1')
    )
    const text = rows.find((row) => row.text === name)
    const [, second] = ofType(rows, 'schematic_component')
    const area = drawnArea(rows, second.schematic_component_id)

    assert.equal(text.position.x, 5)
    // Even narrow letters are wider than a third of their height.
    const textEnd = text.position.x + (name.length * text.font_size) / 3
    assert.equal(area.minX > textEnd || area.minY > 2 || area.maxY < -2, true)
})

test('library symbols lie side by side on their preview sheet', () => {
    const names = Array.from({ length: 7 }, (_, index) => 'PART_' + index)
    const rows = preview(...names.map((name) => symbol(name)))
    const components = ofType(rows, 'schematic_component')
    const areas = components.map((component) =>
        drawnArea(rows, component.schematic_component_id)
    )

    assert.equal(areas.length, names.length)
    assert.deepEqual(components[0].center, { x: 0, y: 0 })
    for (const [index, first] of areas.entries()) {
        for (const second of areas.slice(index + 1)) {
            assert.equal(
                first.maxX < second.minX ||
                    second.maxX < first.minX ||
                    first.maxY < second.minY ||
                    second.maxY < first.minY,
                true
            )
        }
    }
    assert.equal(new Set(components.map((row) => row.center.y)).size > 1, true)
    // Every symbol stays on the pin grid of the library.
    for (const { center } of components) {
        assert.equal(Math.abs((center.x / 1.27) % 1) < 1e-6, true)
        assert.equal(Math.abs((center.y / 1.27) % 1) < 1e-6, true)
    }
})

test('every symbol of a library keeps its own shape', () => {
    const single = preview(symbol('PART_1'))
    const shared = preview(symbol('PART_0'), symbol('PART_1'))
    const shape = (rows) => {
        const component = ofType(rows, 'schematic_component').at(-1)
        const area = drawnArea(rows, component.schematic_component_id)
        return [
            area.maxX - area.minX,
            area.maxY - area.minY,
            component.center.x - area.minX,
            component.center.y - area.minY
        ].map((value) => Number(value.toFixed(6)))
    }

    assert.deepEqual(shape(shared), shape(single))
})

test('library preview draws curves where KiCad draws them', () => {
    const curve = (fill) =>
        ofType(
            preview(
                symbol('PART', {
                    pins: pin('1', 'NORTH', [0, 6, 270]),
                    body: `(bezier
                        (pts (xy -4 0) (xy -4 4) (xy 4 4) (xy 4 0))
                        (stroke (width 0.2) (type default)) ${fill})`
                })
            ),
            'schematic_path'
        )[0]
    const { points, stroke_width } = curve('')

    assert.deepEqual(points[0], { x: -4, y: 0 })
    assert.deepEqual(points[(points.length - 1) / 2], { x: 0, y: 3 })
    assert.deepEqual(points.at(-1), { x: 4, y: 0 })
    assert.equal(stroke_width, 0.2)

    assert.equal(curve('').is_filled, false)
    assert.equal(curve('(fill (type none))').is_filled, false)
    assert.equal(curve('(fill (type outline))').is_filled, true)
    assert.equal(curve('(fill (type background))').is_filled, true)
    assert.equal(
        curve('(fill (type color) (color 40 160 60 1))').is_filled,
        true
    )
    assert.equal(
        curve('(fill (type hatch) (color 40 160 60 1))').is_filled,
        false
    )
})

test('a library symbol ends at its curve, not at the control points', () => {
    const rows = preview(
        symbol('PART', {
            pins: pin('1', 'NORTH', [0, 5, 270]),
            body: `(bezier
                (pts (xy -4 0) (xy -4 4) (xy 4 4) (xy 4 0))
                (stroke (width 0) (type default)) (fill (type background)))`
        })
    )
    const [port] = ofType(rows, 'schematic_port')

    assert.equal(port.side_of_component, 'top')
    assert.equal(port.distance_from_component_edge, 2)
})

test('library pins survive the way through CircuitJSON and back to KiCad', () => {
    const rows = preview(
        symbol('PART', {
            options: '(pin_names hide)',
            pins:
                pin('1', 'WEST', [-4, 0, 0]) +
                pin('2', 'EAST', [4, 0, 180]) +
                pin('3', '~', [0, -4, 90])
        })
    )
    const result = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'Round Trip'
    })
    const entry = result.entries.find(({ path }) => path.endsWith('.kicad_sym'))
    const [exported] = KicadSymbolLibraryParser.parse(
        new TextDecoder().decode(entry.bytes)
    ).symbols

    assert.deepEqual(
        exported.pins.map(({ number, name, orientation }) => [
            number,
            name,
            orientation
        ]),
        [
            ['1', 'WEST', 'right'],
            ['2', 'EAST', 'left'],
            ['3', '3', 'top']
        ]
    )
})
