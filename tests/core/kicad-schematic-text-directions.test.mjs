// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { Parser } from '../../src/parser.mjs'
import { CircuitJsonKicadProjectExporter } from '../../src/legacy-parser.mjs'

const FIELD_ANGLES = [0, 90, 180, 270]
// How KiCad 10 draws a field that stands to the left bottom of its place, for
// every rotation and mirror axis of the symbol and for four angles of the
// field. Each entry has the clockwise rotation and the anchor of the text as a
// reader of the sheet sees them.
const FIELD_LOOKS = [
    ['0', '0 bottom_left', '270 bottom_left', '0 top_right', '270 top_right'],
    ['0 x', '0 top_left', '270 bottom_right', '0 bottom_right', '270 top_left'],
    ['0 y', '0 bottom_right', '270 top_left', '0 top_left', '270 bottom_right'],
    ['90', '270 bottom_left', '0 top_right', '270 top_right', '0 bottom_left'],
    [
        '90 x',
        '270 bottom_right',
        '0 bottom_right',
        '270 top_left',
        '0 top_left'
    ],
    [
        '90 y',
        '270 top_left',
        '0 top_left',
        '270 bottom_right',
        '0 bottom_right'
    ],
    ['180', '0 top_right', '270 top_right', '0 bottom_left', '270 bottom_left'],
    [
        '180 x',
        '0 bottom_right',
        '270 top_left',
        '0 top_left',
        '270 bottom_right'
    ],
    [
        '180 y',
        '0 top_left',
        '270 bottom_right',
        '0 bottom_right',
        '270 top_left'
    ],
    ['270', '270 top_right', '0 bottom_left', '270 bottom_left', '0 top_right'],
    [
        '270 x',
        '270 top_left',
        '0 top_left',
        '270 bottom_right',
        '0 bottom_right'
    ],
    [
        '270 y',
        '270 bottom_right',
        '0 bottom_right',
        '270 top_left',
        '0 top_left'
    ]
]

/**
 * Writes the effects of a text.
 * @param {string} [justify] Alignment, or nothing for a text that states none.
 * @returns {string}
 */
function effects(justify = '') {
    return `(effects (font (size 1.27 1.27)) ${justify && `(justify ${justify})`})`
}

/**
 * Converts a made-up sheet to CircuitJSON rows.
 * @param {string} content Content of the sheet.
 * @returns {object[]}
 */
function rowsOf(content) {
    const source = `(kicad_sch (version 20250114) (generator "made") (paper "A3")
        (lib_symbols (symbol "Made:BOX"
            (property "Reference" "U" (at 0 5 0) ${effects()})
            (property "Value" "BOX" (at 0 -5 0) ${effects()})
            (symbol "BOX_1_1" (rectangle (start -1 1) (end 1 -1)
                (stroke (width 0) (type default)) (fill (type none))))))
        ${content})`
    return Parser.parse({ fileName: 'made.kicad_sch', data: source }).model
}

/**
 * Sends rows to KiCad and back.
 * @param {object[]} rows CircuitJSON rows of a sheet.
 * @returns {object[]}
 */
function sentBack(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const entry = entries.find(({ path }) => path.endsWith('.kicad_sch'))
    return Parser.parse({
        fileName: 'made.kicad_sch',
        data: new TextDecoder().decode(entry.bytes)
    }).model
}

/**
 * Describes how a text of the sheet looks.
 * @param {object[]} rows CircuitJSON rows.
 * @param {string} value Words of the text.
 * @returns {{ x: number, y: number, look: string }}
 */
function lookOf(rows, value) {
    const text = rows.find(
        (row) => row.type === 'schematic_text' && row.text === value
    )
    assert.ok(text, 'Missing text: ' + value)
    const { x, y } = text.position
    return { x, y, look: `${text.rotation} ${text.anchor}` }
}

/**
 * Places a symbol for every rotation, mirror axis, and angle of its value.
 * @returns {string}
 */
function turnedSymbols() {
    return FIELD_LOOKS.flatMap(([placement], row) => {
        const [rotation, mirror] = placement.split(' ')
        return FIELD_ANGLES.map((angle, column) => {
            const [x, y] = [20 + column * 30, 20 + row * 20]
            return `(symbol (lib_id "Made:BOX") (at ${x} ${y} ${rotation})
                ${mirror ? `(mirror ${mirror})` : ''} (unit 1)
                (uuid "00000000-0000-4000-8000-00000000${10 + row}${10 + column}")
                (property "Reference" "U${row * 4 + column + 1}" (at ${x} ${y} 0) ${effects()})
                (property "Value" "${placement} at ${angle}"
                    (at ${x + 3} ${y + 4} ${angle}) ${effects('left bottom')}))`
        })
    }).join('\n')
}

test('Rows state the fields of turned and mirrored symbols as KiCad draws them', () => {
    const rows = rowsOf(turnedSymbols())
    for (const [row, [placement, ...looks]] of FIELD_LOOKS.entries()) {
        for (const [column, look] of looks.entries()) {
            assert.deepEqual(
                lookOf(rows, `${placement} at ${FIELD_ANGLES[column]}`),
                { x: 23 + column * 30, y: 24 + row * 20, look },
                `${placement} at ${FIELD_ANGLES[column]}`
            )
        }
    }
})

test('Fields of turned and mirrored symbols keep their look on the way back', () => {
    const rows = rowsOf(turnedSymbols())
    const back = sentBack(rows)
    for (const { type, text } of rows) {
        if (type !== 'schematic_text') continue
        assert.deepEqual(lookOf(back, text), lookOf(rows, text), text)
    }
})

test('Texts of a sheet read to the right or upwards at every angle', () => {
    const looks = {
        '': ['0 center', '270 center', '0 center', '270 center'],
        left: [
            '0 center_left',
            '270 center_left',
            '0 center_left',
            '270 center_left'
        ],
        'right top': [
            '0 top_right',
            '270 top_right',
            '0 top_right',
            '270 top_right'
        ],
        bottom: [
            '0 bottom_center',
            '270 bottom_center',
            '0 bottom_center',
            '270 bottom_center'
        ]
    }
    const texts = Object.entries(looks).flatMap(([justify, expected], row) =>
        expected.map((look, column) => ({
            value: `${justify || 'none'} at ${column * 90}`,
            at: [20 + column * 30, 20 + row * 20, column * 90],
            justify,
            look
        }))
    )
    const rows = rowsOf(
        texts
            .map(
                ({ value, at, justify }) =>
                    `(text "${value}" (at ${at.join(' ')}) ${effects(justify)})`
            )
            .join('\n')
    )
    const back = sentBack(rows)
    for (const { value, at, look } of texts) {
        const expected = { x: at[0], y: at[1], look }
        assert.deepEqual(lookOf(rows, value), expected, value)
        assert.deepEqual(lookOf(back, value), expected, value + ' back')
    }
})

test('The angle of a text box turns its text and not its outline', () => {
    const box = (value, y, angle, justify) =>
        `(text_box "${value}" (at 20 ${y} ${angle}) (size 24 14)
            (margins 1 2 3 4) (stroke (width 0) (type default))
            (fill (type none)) ${effects(justify)})`
    const rows = rowsOf(
        [
            box('LEVEL', 20, 0, 'left top'),
            box('LEVEL END', 40, 0, 'right bottom'),
            box('UPWARDS', 60, 90, 'left top'),
            box('UPWARDS END', 80, 90, 'right bottom'),
            box('MIDDLE', 100, 90, '')
        ].join('\n')
    )

    assert.deepEqual(lookOf(rows, 'LEVEL'), {
        x: 21,
        y: 22,
        look: '0 top_left'
    })
    assert.deepEqual(lookOf(rows, 'LEVEL END'), {
        x: 41,
        y: 50,
        look: '0 bottom_right'
    })
    assert.deepEqual(lookOf(rows, 'UPWARDS'), {
        x: 21,
        y: 70,
        look: '270 top_left'
    })
    assert.deepEqual(lookOf(rows, 'UPWARDS END'), {
        x: 41,
        y: 82,
        look: '270 bottom_right'
    })
    assert.deepEqual(lookOf(rows, 'MIDDLE'), {
        x: 32,
        y: 107,
        look: '270 center'
    })
    const outlines = rows.filter((row) => row.type === 'schematic_rect')
    assert.deepEqual(
        outlines.map(({ center, width, height, rotation }) => [
            center.y,
            width,
            height,
            rotation
        ]),
        [27, 47, 67, 87, 107].map((y) => [y, 24, 14, 0])
    )
})
