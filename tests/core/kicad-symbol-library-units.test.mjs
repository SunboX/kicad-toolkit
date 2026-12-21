// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonKicadProjectExporter } from '../../src/core/kicad/CircuitJsonKicadProjectExporter.mjs'
import { KicadParser } from '../../src/core/kicad/KicadParser.mjs'
import { KicadSymbolLibraryParser } from '../../src/core/kicad/KicadSymbolLibraryParser.mjs'

const FONT = '(effects (font (size 1.27 1.27)))'
const BODY = `(rectangle (start -2.54 2.54) (end 2.54 -2.54)
    (stroke (width 0) (type default)) (fill (type background)))`

/**
 * Writes one pin of a made-up library symbol.
 * @param {string} number Pin number.
 * @param {{ type?: string, shape?: string, at?: string, length?: number }} [settings] Electrical type, shape, connection point with angle, and length.
 * @returns {string}
 */
function pin(number, settings = {}) {
    const {
        type = 'passive',
        shape = 'line',
        at = '-5.08 0 0',
        length = 2.54
    } = settings
    return `(pin ${type} ${shape} (at ${at}) (length ${length})
        (name "P${number}" ${FONT}) (number "${number}" ${FONT}))`
}

/**
 * Writes one text of a made-up library symbol.
 * @param {string} value Words of the text.
 * @param {{ at?: string, effects?: string, mark?: string }} [settings] Place and angle, further effects, and a word before the text.
 * @returns {string}
 */
function text(value, { at = '0 0 0', effects = '', mark = '' } = {}) {
    return `(text ${mark} "${value}" (at ${at})
        (effects (font (size 1.27 1.27)) ${effects}))`
}

/**
 * Writes a made-up library symbol from the content of its nested symbols.
 * @param {string} name Symbol name.
 * @param {Record<string, string>} parts Content by unit and body style, such as `1_1`.
 * @param {string} [outside] Content outside of the nested symbols.
 * @returns {string}
 */
function symbol(name, parts, outside = '') {
    const nested = Object.entries(parts).map(
        ([place, content]) => `(symbol "${name}_${place}" ${content})`
    )
    return `(symbol "${name}"
        (property "Reference" "U" (at 0 5.08 0) ${FONT})
        (property "Value" "${name}" (at 0 -5.08 0) ${FONT})
        ${outside} ${nested.join('\n')})`
}

/**
 * Converts made-up library symbols to the CircuitJSON rows of their preview.
 * @param {...string} symbols Symbol sources.
 * @returns {Record<string, any>[]}
 */
function preview(...symbols) {
    return KicadParser.parseArrayBuffer(
        'Made.kicad_sym',
        new TextEncoder().encode(library(symbols))
    )
}

/**
 * Writes a made-up symbol library.
 * @param {string[]} symbols Symbol sources.
 * @returns {string}
 */
function library(symbols) {
    return `(kicad_symbol_lib (version 20251024) (generator "made")
        ${symbols.join('\n')})`
}

/**
 * Selects rows of one type.
 * @param {Record<string, any>[]} rows CircuitJSON rows.
 * @param {string} type Row type.
 * @returns {Record<string, any>[]}
 */
function ofType(rows, type) {
    return rows.filter((row) => row.type === type)
}

/**
 * Groups the drawn rows by the schematic component that owns them.
 * @param {Record<string, any>[]} rows CircuitJSON rows.
 * @returns {{ component: Record<string, any>, rows: Record<string, any>[] }[]}
 */
function byComponent(rows) {
    return ofType(rows, 'schematic_component').map((component) => ({
        component,
        rows: rows.filter(
            (row) =>
                row.type !== 'schematic_component' &&
                row.schematic_component_id === component.schematic_component_id
        )
    }))
}

/**
 * Returns the texts of some rows.
 * @param {Record<string, any>[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function words(rows) {
    return ofType(rows, 'schematic_text').map((row) => row.text)
}

test('a symbol library states the unit and body style of every part', () => {
    const line = '(stroke (width 0) (type default)) (fill (type none))'
    const [part] = KicadSymbolLibraryParser.parse(
        library([
            symbol(
                'PART',
                {
                    '0_1': `(polyline (pts (xy 0 0) (xy 1 1)) ${line})`,
                    '1_1': pin('1') + text('FIRST'),
                    '2_1': pin('2') + text('SECOND', { at: '1 2 900' }),
                    '2_2': pin('2', { shape: 'inverted' })
                },
                pin('3')
            )
        ])
    ).symbols
    const places = (parts) => parts.map(({ unit, convert }) => [unit, convert])

    assert.deepEqual(
        part.pins.map(({ number, unit, convert }) => [number, unit, convert]),
        [
            ['3', 1, 1],
            ['1', 1, 1],
            ['2', 2, 1],
            ['2', 2, 2]
        ]
    )
    assert.deepEqual(places(part.graphics.lines), [[0, 1]])
    assert.deepEqual(
        part.texts.map((row) => [
            row.value,
            row.at,
            row.unit,
            row.convert,
            row.fontSize
        ]),
        [
            ['FIRST', { x: 0, y: 0, rotation: 0 }, 1, 1, 1.27],
            ['SECOND', { x: 1, y: 2, rotation: 90 }, 2, 1, 1.27]
        ]
    )
    assert.deepEqual(places(part.units), [
        [0, 1],
        [1, 1],
        [2, 1],
        [2, 2]
    ])
    assert.deepEqual(
        part.units.map(({ pins, texts }) => [pins.length, texts.length]),
        [
            [0, 0],
            [1, 1],
            [1, 1],
            [1, 0]
        ]
    )
})

test('the units of a library symbol stand side by side', () => {
    const rows = preview(
        symbol('GATES', {
            '0_1': BODY,
            '1_1': pin('1') + pin('2', { at: '5.08 0 180' }),
            '2_1': pin('3') + pin('4', { at: '5.08 0 180' }),
            '3_1': pin('5')
        }),
        symbol('SINGLE', { '0_1': BODY, '1_1': pin('1') })
    )
    const [sourceGates, sourceSingle] = ofType(rows, 'source_component')
    const symbols = ofType(rows, 'schematic_symbol')
    const units = byComponent(rows)

    // Every unit is a component of its own, and all share symbol and part.
    assert.equal(symbols.length, 2)
    assert.deepEqual(
        units.map(({ component }) => [
            component.source_component_id,
            component.schematic_symbol_id
        ]),
        [
            ...Array(3).fill([
                sourceGates.source_component_id,
                symbols[0].schematic_symbol_id
            ]),
            [sourceSingle.source_component_id, symbols[1].schematic_symbol_id]
        ]
    )
    // KiCad adds a letter to the reference if there are several units.
    assert.deepEqual(
        units.map((unit) => words(unit.rows)),
        [
            ['UA', 'GATES'],
            ['UB', 'GATES'],
            ['UC', 'GATES'],
            ['U', 'SINGLE']
        ]
    )
    // Each unit shows its own pins and the body that all of them share.
    assert.deepEqual(
        units.map((unit) => [
            ofType(unit.rows, 'schematic_rect').length,
            ofType(unit.rows, 'schematic_port').map(
                ({ display_pin_label: label }) => label
            )
        ]),
        [
            [1, ['P1', 'P2']],
            [1, ['P3', 'P4']],
            [1, ['P5']],
            [1, ['P1']]
        ]
    )
    // The units stand in one row, and nothing of them overlaps.
    const areas = units.slice(0, 3).map((unit) => {
        const across = unit.rows.flatMap((row) =>
            row.type === 'schematic_line'
                ? [row.x1, row.x2]
                : row.type === 'schematic_rect'
                  ? [row.center.x - row.width / 2, row.center.x + row.width / 2]
                  : []
        )
        const [body] = ofType(unit.rows, 'schematic_rect')
        return {
            left: Math.min(...across),
            right: Math.max(...across),
            y: body.center.y
        }
    })
    assert.equal(new Set(areas.map(({ y }) => y)).size, 1)
    assert.equal(areas[0].right < areas[1].left, true)
    assert.equal(areas[1].right < areas[2].left, true)
})

test('every row of a library symbol with several units has its own id', () => {
    const shared = BODY + pin('9', { at: '0 -5.08 90', shape: 'inverted' })
    const first = pin('1', { shape: 'clock' }) + text('ONE\\nTWO')
    const rows = preview(
        symbol('PAIR', {
            '0_1': shared + text('BOTH'),
            '1_1': first,
            '2_1': pin('2', { shape: 'clock' }) + text('ONE\\nTWO')
        })
    )
    const ids = (entries) => entries.map((row) => row[row.type + '_id'])

    assert.equal(new Set(ids(rows)).size, rows.length)
    // The first unit keeps the ids that it has in a symbol without others.
    const alone = preview(
        symbol('PAIR', { '0_1': shared + text('BOTH'), '1_1': first })
    ).filter(({ type }) => type.startsWith('schematic_'))
    assert.deepEqual(
        ids(alone).filter((id) => !ids(rows).includes(id)),
        []
    )
    // Both units show the shared pin, and it stays one pin of the part.
    const ports = ofType(rows, 'schematic_port')
    assert.equal(ports.length, 4)
    assert.equal(new Set(ports.map((row) => row.source_port_id)).size, 3)
    assert.equal(ofType(rows, 'source_port').length, 3)
})

test('the preview of a library symbol shows its first body style only', () => {
    const rows = preview(
        symbol(
            'STYLES',
            {
                '0_0': text('ALWAYS'),
                '1_0': text('EVERY STYLE'),
                '1_1': BODY + pin('1') + text('FIRST STYLE'),
                '1_2':
                    pin('1', { at: '-7.62 0 0' }) +
                    pin('8', { at: '7.62 0 180' }) +
                    text('OTHER STYLE'),
                '3_1': text('THIRD UNIT')
            },
            text('OUTSIDE')
        )
    )

    // Content outside of nested symbols belongs to the first unit. The letters
    // follow the numbers of the units, even if the library leaves one out.
    assert.deepEqual(
        byComponent(rows).map((unit) => words(unit.rows)),
        [
            ['UA', 'STYLES', 'OUTSIDE', 'ALWAYS', 'EVERY STYLE', 'FIRST STYLE'],
            ['UC', 'STYLES', 'ALWAYS', 'THIRD UNIT']
        ]
    )
    assert.deepEqual(
        ofType(rows, 'schematic_port').map(({ center }) => center.x),
        [-5.08]
    )
    // The part keeps a pin that only the other body style has.
    assert.deepEqual(
        ofType(rows, 'source_port').map((row) => row.name),
        ['P1', 'P8']
    )
})

test('the preview shows the texts inside of a library symbol', () => {
    const corner = '(justify left bottom)'
    const rows = preview(
        symbol('PART', {
            '1_1': [
                BODY,
                text('FLAT', { at: '1 2 0', effects: corner }),
                text('TURNED', { at: '1 2 900', effects: corner }),
                text('MIDDLE'),
                text('HIDDEN', { effects: '(hide yes)' }),
                text('PRIVATE', { mark: 'private' }),
                text('${REFERENCE} ${VALUE} ${UNIT}'),
                `(text "SMALL" (at 0 0 0) (effects
                    (font (size 0.5 0.8) (color 10 20 30 1))))`
            ].join('\n')
        })
    )
    const texts = ofType(rows, 'schematic_text').slice(2)

    // A library counts upwards and a preview downwards. Rows turn clockwise,
    // so a text that reads upwards has 270 degrees.
    assert.deepEqual(
        texts.map((row) => [
            row.text,
            row.position,
            row.rotation,
            row.anchor,
            row.font_size
        ]),
        [
            ['FLAT', { x: 1, y: -2 }, 0, 'bottom_left', 1.27],
            ['TURNED', { x: 1, y: -2 }, 270, 'bottom_left', 1.27],
            ['MIDDLE', { x: 0, y: 0 }, 0, 'center', 1.27],
            ['U PART ${UNIT}', { x: 0, y: 0 }, 0, 'center', 1.27],
            ['SMALL', { x: 0, y: 0 }, 0, 'center', 0.5]
        ]
    )
    assert.equal(texts.at(-1).color, 'rgba(10,20,30,1)')
})

test('every line of a library text is a row at its place', () => {
    const value = 'ONE\\nTWO\\n\\nFOUR\\n'
    const lines = (at, effects) =>
        ofType(
            preview(symbol('PART', { '1_1': text(value, { at, effects }) })),
            'schematic_text'
        )
            .slice(2)
            .map((row) => [
                row.text,
                Math.round(row.position.x * 1000) / 1000,
                Math.round(row.position.y * 1000) / 1000
            ])
    // Lines are 1.61 times as far apart as their letters are high. An empty
    // line keeps its place, and an empty end has none.
    const pitch = 2.045

    assert.deepEqual(lines('0 0 0', '(justify left top)'), [
        ['ONE', 0, 0],
        ['TWO', 0, pitch],
        ['FOUR', 0, 6.134]
    ])
    assert.deepEqual(lines('0 0 0', '(justify left bottom)'), [
        ['ONE', 0, -6.134],
        ['TWO', 0, -4.089],
        ['FOUR', 0, 0]
    ])
    // A text that reads upwards continues to the right.
    assert.deepEqual(lines('0 0 900', ''), [
        ['ONE', -3.067, 0],
        ['TWO', -1.022, 0],
        ['FOUR', 3.067, 0]
    ])
})

test('the preview shows the text boxes of a library symbol', () => {
    const box = (value, settings, mark = '') => `(text_box ${mark} "${value}"
        (at -5 5 ${settings.angle ?? 0}) (size 10 -4) (margins 0.5 0.6 0.7 0.8)
        (stroke (width 0.2) (type default)) (fill (type background))
        (effects (font (size 1 1)) (justify left top)))`
    const rows = preview(
        symbol('PART', {
            '1_1': [
                box('FLAT', {}),
                box('TURNED', { angle: 90 }),
                box('PRIVATE', {}, 'private')
            ].join('\n')
        })
    )

    assert.deepEqual(
        ofType(rows, 'schematic_rect').map((row) => [
            row.center,
            row.width,
            row.height,
            row.stroke_width,
            row.is_filled
        ]),
        Array(2).fill([{ x: 0, y: -3 }, 10, 4, 0.2, true])
    )
    assert.deepEqual(
        ofType(rows, 'schematic_text')
            .slice(2)
            .map((row) => [row.text, row.position, row.rotation, row.anchor]),
        [
            ['FLAT', { x: -4.5, y: -4.4 }, 0, 'top_left'],
            ['TURNED', { x: -4.5, y: -1.8 }, 270, 'top_left']
        ]
    )
})

test('the preview draws the marks of the pins as KiCad does', () => {
    // The pins end at x -2.54 and at y -2.54. Each entry has the place where
    // the line of the pin starts, the circles with their radius, and the open
    // lines, all measured in the export of KiCad 10.
    const west = { at: '-5.08 0 0' }
    const north = { at: '0 5.08 270' }
    const clockWest = [
        [-2.54, -0.635],
        [-1.27, 0],
        [-2.54, 0.635]
    ]
    const cases = [
        ['line', west, [-2.54, 0], [], []],
        ['inverted', west, [-3.81, 0], [[-3.175, 0, 0.635]], []],
        ['clock', west, [-2.54, 0], [], [clockWest]],
        ['inverted_clock', west, [-3.81, 0], [[-3.175, 0, 0.635]], [clockWest]],
        [
            'input_low',
            west,
            [-2.54, 0],
            [],
            [
                [
                    [-3.81, 0],
                    [-3.81, -1.27],
                    [-2.54, 0]
                ]
            ]
        ],
        [
            'clock_low',
            west,
            [-2.54, 0],
            [],
            [
                clockWest,
                [
                    [-3.81, 0],
                    [-3.81, -1.27],
                    [-2.54, 0]
                ]
            ]
        ],
        [
            'output_low',
            west,
            [-2.54, 0],
            [],
            [
                [
                    [-2.54, -1.27],
                    [-3.81, 0]
                ]
            ]
        ],
        [
            'edge_clock_high',
            west,
            [-3.81, 0],
            [],
            [
                [
                    [-2.54, -0.635],
                    [-3.81, 0],
                    [-2.54, 0.635]
                ]
            ]
        ],
        [
            'non_logic',
            west,
            [-2.54, 0],
            [],
            [
                [
                    [-3.175, -0.635],
                    [-1.905, 0.635]
                ],
                [
                    [-3.175, 0.635],
                    [-1.905, -0.635]
                ]
            ]
        ],
        ['inverted', north, [0, -3.81], [[0, -3.175, 0.635]], []],
        [
            'clock',
            north,
            [0, -2.54],
            [],
            [
                [
                    [-0.635, -2.54],
                    [0, -1.27],
                    [0.635, -2.54]
                ]
            ]
        ],
        [
            'input_low',
            north,
            [0, -2.54],
            [],
            [
                [
                    [0, -3.81],
                    [-1.27, -3.81],
                    [0, -2.54]
                ]
            ]
        ],
        [
            'output_low',
            north,
            [0, -2.54],
            [],
            [
                [
                    [-1.27, -2.54],
                    [0, -3.81]
                ]
            ]
        ]
    ]
    const round = (value) => Math.round(value * 1000) / 1000 + 0
    // A line looks the same from both ends.
    const line = (points) =>
        [points, points.toReversed()].map(String).sort().at(0)

    for (const [shape, side, start, circles, lines] of cases) {
        const rows = preview(
            symbol('PART', {
                '0_1': BODY,
                '1_1': pin('1', { ...side, shape })
            })
        )
        const [drawn] = ofType(rows, 'schematic_line')
        const label = shape + ' at ' + side.at

        assert.deepEqual([drawn.x2, drawn.y2].map(round), start, label)
        assert.deepEqual(
            ofType(rows, 'schematic_circle').map((row) =>
                [row.center.x, row.center.y, row.radius].map(round)
            ),
            circles,
            label
        )
        assert.deepEqual(
            ofType(rows, 'schematic_path')
                .map(({ points }) =>
                    line(points.map(({ x, y }) => [round(x), round(y)]))
                )
                .sort(),
            lines.map(line).sort(),
            label
        )
    }
})

test('a pin without a connection has a cross at its end', () => {
    const rows = preview(
        symbol('PART', {
            '0_1': BODY,
            '1_1': pin('1', { type: 'no_connect', shape: 'inverted' })
        })
    )

    assert.equal(ofType(rows, 'schematic_circle').length, 1)
    assert.deepEqual(
        ofType(rows, 'schematic_path')
            .flatMap(({ points }) => points)
            .map(({ x, y }) => [x, y].map((value) => value.toFixed(3)).join()),
        ['-5.461,-0.381', '-4.699,0.381', '-5.461,0.381', '-4.699,-0.381']
    )
})

test('marks lie above the body, and hidden pins have none', () => {
    const rows = preview(
        symbol('PART', {
            '0_1': BODY,
            '1_1':
                pin('1', { shape: 'clock' }) +
                pin('2', { at: '5.08 0 180', shape: 'inverted' }) +
                pin('3', { at: '0 5.08 270', shape: 'inverted hide' })
        })
    )
    const order = (type) => rows.findIndex((row) => row.type === type)
    const marks = [
        ...ofType(rows, 'schematic_circle'),
        ...ofType(rows, 'schematic_path')
    ]

    assert.equal(marks.length, 2)
    assert.equal(order('schematic_rect') < order('schematic_circle'), true)
    assert.equal(order('schematic_rect') < order('schematic_path'), true)
    for (const mark of marks) {
        assert.equal(mark.is_filled, false)
        assert.equal(mark.stroke_width, 0.15)
        assert.equal(mark.color ?? mark.stroke_color, '#1f2430')
    }
})

test('a library symbol keeps clear of the texts inside another one', () => {
    const long = 'A TEXT THAT IS MUCH WIDER THAN THE BODY'
    const rows = preview(
        symbol('WIDE', {
            '1_1': BODY + text(long, { at: '3 0 0', effects: '(justify left)' })
        }),
        symbol('NEXT', { '1_1': BODY })
    )
    const [wide] = ofType(rows, 'schematic_text').filter(
        (row) => row.text === long
    )
    const [, next] = ofType(rows, 'schematic_rect')
    const end = wide.position.x + long.length * wide.font_size * 0.65

    assert.equal(
        next.center.x - next.width / 2 > end ||
            next.center.y - next.height / 2 > wide.position.y,
        true
    )
})

test('the pins of every unit come back to KiCad', () => {
    const rows = preview(
        symbol('GATES', {
            '0_1': BODY,
            '1_1': pin('1') + pin('2', { at: '5.08 0 180', shape: 'inverted' }),
            '2_1': pin('3') + pin('4', { at: '5.08 0 180' })
        })
    )
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'Way Back'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_sym'))
    const { symbols } = KicadSymbolLibraryParser.parse(
        new TextDecoder().decode(bytes)
    )

    assert.equal(symbols.length, 1)
    assert.deepEqual(
        symbols[0].pins.map(({ number, name }) => [number, name]),
        [
            ['1', 'P1'],
            ['2', 'P2'],
            ['3', 'P3'],
            ['4', 'P4']
        ]
    )
})
