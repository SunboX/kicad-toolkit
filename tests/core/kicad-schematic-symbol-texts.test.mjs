// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { KicadSchematicParser } from '../../src/core/kicad/KicadSchematicParser.mjs'
import { Parser } from '../../src/parser.mjs'
import { SchematicSvgRenderer } from '../../src/ui/SchematicSvgRenderer.mjs'

const FONT = '(effects (font (size 1.27 1.27)))'
// How KiCad 10 draws two texts at (3, 1) of a symbol for every rotation and
// mirror axis of the symbol. Both stand to the left bottom of their anchor in
// the library, the first one reads to the right and the second one upwards.
// Each entry has the anchor beside the origin of the symbol, the direction,
// and the sides of the anchor on the sheet.
const PLACEMENTS = [
    ['0', [3, -1, 0, 'left', 'bottom'], [3, -1, 90, 'left', 'bottom']],
    ['90', [-1, -3, 90, 'left', 'bottom'], [-1, -3, 0, 'right', 'bottom']],
    ['180', [-3, 1, 0, 'right', 'bottom'], [-3, 1, 90, 'right', 'bottom']],
    ['270', [1, 3, 90, 'right', 'bottom'], [1, 3, 0, 'left', 'bottom']],
    ['0 x', [3, 1, 0, 'left', 'top'], [3, 1, 90, 'right', 'bottom']],
    ['90 x', [-1, 3, 90, 'right', 'bottom'], [-1, 3, 0, 'right', 'top']],
    ['180 x', [-3, -1, 0, 'right', 'bottom'], [-3, -1, 90, 'left', 'top']],
    ['270 x', [1, -3, 90, 'left', 'bottom'], [1, -3, 0, 'left', 'top']],
    ['0 y', [-3, -1, 0, 'right', 'bottom'], [-3, -1, 90, 'left', 'top']],
    ['90 y', [1, -3, 90, 'left', 'bottom'], [1, -3, 0, 'left', 'top']],
    ['180 y', [3, 1, 0, 'left', 'top'], [3, 1, 90, 'right', 'bottom']],
    ['270 y', [-1, 3, 90, 'right', 'bottom'], [-1, 3, 0, 'right', 'top']]
]

/**
 * Writes one text of a made-up library symbol.
 * @param {string} value Words of the text.
 * @param {{ at?: string, font?: string, effects?: string, mark?: string }} [settings] Place and angle, font settings, further effects, and a word before the text.
 * @returns {string}
 */
function text(value, settings = {}) {
    const { at = '0 0 0', font = '', effects = '', mark = '' } = settings
    return `(text ${mark} "${value}" (at ${at})
        (effects (font (size 1.27 1.27) ${font}) ${effects}))`
}

/**
 * Writes a text box of 10 mm by 4 mm with its upper left corner at (-5, 5).
 * @param {string} value Words of the text.
 * @param {{ angle?: number, effects?: string, margins?: string, mark?: string }} [settings] Angle, further effects, margins, and a word before the text.
 * @returns {string}
 */
function textBox(value, settings = {}) {
    const { angle = 0, effects = '', margins, mark = '' } = settings
    return `(text_box ${mark} "${value}" (at -5 5 ${angle}) (size 10 -4)
        ${margins ? `(margins ${margins})` : ''}
        (stroke (width 0.2) (type default)) (fill (type none))
        (effects (font (size 1.27 1.27)) ${effects}))`
}

/**
 * Writes a sheet with one made-up library symbol.
 * @param {string} content Content of the library symbol.
 * @param {string[]} [places] Settings of every place where the symbol stands, 40 mm apart.
 * @returns {string}
 */
function sheet(content, places = ['']) {
    const placed = places.map((settings, index) => {
        const [rotation = '0', mirror] = settings.split(' ').filter(Boolean)
        return place(index + 1, { rotation, mirror })
    })
    return `(kicad_sch (version 20250114) (generator "made") (paper "A4")
        (lib_symbols (symbol "Made:PART" ${content}))
        ${placed.join('\n')})`
}

/**
 * Places the made-up library symbol.
 * @param {number} number Running number, which sets the place and the reference.
 * @param {{ rotation?: string, mirror?: string, unit?: number, convert?: number, fields?: string }} [settings] Placement, unit, body style, and further fields.
 * @returns {string}
 */
function place(number, settings = {}) {
    const { rotation = '0', mirror, unit = 1, convert, fields = '' } = settings
    return `(symbol (lib_id "Made:PART") (at ${number * 40} 100 ${rotation})
        ${mirror ? `(mirror ${mirror})` : ''} (unit ${unit})
        ${convert ? `(convert ${convert})` : ''} (uuid "made-${number}")
        (property "Reference" "U${number}" (at 0 0 0) ${FONT})
        (property "Value" "PART" (at 0 0 0) ${FONT})
        ${fields})`
}

/**
 * Parses a sheet.
 * @param {string} source Sheet source.
 * @returns {Record<string, any>} Native schematic model.
 */
function parse(source) {
    return KicadSchematicParser.parse(source, { fileName: 'made.kicad_sch' })
        .schematic
}

/**
 * Returns the texts that belong to the drawing of the placed symbols.
 * @param {string} source Sheet source.
 * @returns {Record<string, any>[]}
 */
function symbolTexts(source) {
    return parse(source).texts.filter(
        ({ sourceType }) => sourceType === 'symbol_text'
    )
}

/**
 * Returns where a text stands beside the origin of its symbol and how it reads.
 * @param {Record<string, any>} row Native text row.
 * @param {number} [number] Running number of the placed symbol.
 * @returns {[number, number, number, string, string]}
 */
function placement(row, number = 1) {
    const round = (value) => Math.round(value * 1000) / 1000 + 0
    return [
        round(row.x - number * 40),
        round(row.y - 100),
        row.rotation,
        row.font.hAlign,
        row.font.vAlign
    ]
}

test('a symbol text stands where KiCad draws it in every placement', () => {
    const corner = '(justify left bottom)'
    const rows = symbolTexts(
        sheet(
            `(symbol "PART_1_1"
                ${text('FLAT', { at: '3 1 0', effects: corner })}
                ${text('TURNED', { at: '3 1 900', effects: corner })})`,
            PLACEMENTS.map(([settings]) => settings)
        )
    )

    assert.equal(rows.length, 2 * PLACEMENTS.length)
    for (const [index, [settings, flat, turned]] of PLACEMENTS.entries()) {
        const drawn = rows.slice(2 * index, 2 * index + 2)
        assert.deepEqual(
            drawn.map((row) => [row.text, ...placement(row, index + 1)]),
            [
                ['FLAT', ...flat],
                ['TURNED', ...turned]
            ],
            settings
        )
        // The renderers read the sides of the anchor from these fields.
        for (const row of drawn) {
            const { hAlign, vAlign } = row.font
            assert.equal(row.vAlign, vAlign)
            assert.equal(row.anchor, { left: 'start', right: 'end' }[hAlign])
        }
    }
})

test('a symbol text without an alignment stays centered on its anchor', () => {
    const rows = symbolTexts(
        sheet(
            `(symbol "PART_1_1" ${text('WORD', { at: '3 1 0' })})`,
            PLACEMENTS.map(([settings]) => settings)
        )
    )

    assert.equal(rows.length, PLACEMENTS.length)
    for (const row of rows) {
        assert.deepEqual(
            [row.font.hAlign, row.font.vAlign, row.anchor],
            ['center', 'center', 'middle']
        )
    }
})

test('every angle but zero makes a symbol text read upwards', () => {
    const angles = [0, 1, 450, 900, 1800, 2700, -900]
    const rows = symbolTexts(
        sheet(
            `(symbol "PART_1_1" ${angles
                .map((angle) => text('WORD', { at: `0 0 ${angle}` }))
                .join('\n')})`
        )
    )

    assert.deepEqual(
        rows.map(({ rotation }) => rotation),
        [0, 90, 90, 90, 90, 90, 90]
    )
})

test('hidden, private, and empty symbol texts are not drawn', () => {
    const rows = symbolTexts(
        sheet(`(symbol "PART_1_1"
            ${text('SHOWN', { effects: '(hide no)' })}
            ${text('HIDDEN', { effects: '(hide yes)' })}
            ${text('HIDDEN BEFORE', { effects: 'hide' })}
            ${text('PRIVATE', { mark: 'private' })}
            ${text('')}
            ${text('private')})`)
    )

    assert.deepEqual(
        rows.map((row) => row.text),
        ['SHOWN', 'private']
    )
})

test('a symbol text names the fields of the placed symbol', () => {
    const content = `
        (property "Value" "LIBRARY" (at 0 0 0) ${FONT})
        (symbol "PART_0_1" ${text(
            '${REFERENCE} ${value} ${Part No} ${UNIT} ${SHEETNAME}'
        )})`
    const source = (units) => `(kicad_sch (version 20250114) (paper "A4")
        (lib_symbols (symbol "Made:PART" ${content}
            ${units.map((unit) => `(symbol "PART_${unit}_1")`).join(' ')}))
        ${place(7, {
            unit: units.at(-1),
            fields: `(property "Part No" "P-1" (at 0 0 0) ${FONT})`
        })})`

    // Only a symbol with several units has their letters in its reference. The
    // sheet knows no name of its own here, so that word stays as it is written.
    assert.equal(symbolTexts(source([1]))[0].text, 'U7 PART P-1 A ${SHEETNAME}')
    assert.equal(
        symbolTexts(source([1, 2, 3]))[0].text,
        'U7C PART P-1 C ${SHEETNAME}'
    )
})

test('a symbol text keeps its glyph size, its pen, and its color', () => {
    const styles = [
        ['', {}],
        ['(bold yes)', { thickness: 0.254 }],
        ['bold', { thickness: 0.254 }],
        ['(bold no) (italic no)', {}],
        ['(italic yes)', { italic: true }],
        ['(thickness 0.2)', { thickness: 0.2 }],
        // KiCad limits every pen to a quarter of the glyph.
        ['(thickness 1)', { thickness: 0.3175 }],
        ['(color 10 20 30 0.5)', { strokeColor: 'rgba(10,20,30,0.5)' }],
        ['(color 0 0 0 0)', {}]
    ]
    const rows = symbolTexts(
        sheet(`(symbol "PART_1_1"
            ${styles.map(([font]) => text('WORD', { font })).join('\n')}
            (text "WIDE" (at 0 0 0) (effects (font (size 1 3) (bold yes)))))`)
    )

    for (const [index, [font, expected]] of styles.entries()) {
        const { thickness, italic, strokeColor } = rows[index]
        assert.deepEqual(
            { thickness, italic, strokeColor },
            {
                thickness: undefined,
                italic: undefined,
                strokeColor: undefined,
                ...expected
            },
            font
        )
    }
    // The height comes before the width, and a bold pen follows the width.
    const wide = rows.at(-1)
    assert.deepEqual(
        [wide.fontSize, wide.font.height, wide.font.width, wide.thickness],
        [1, 1, 3, 0.25]
    )
})

test('a placed symbol shows its unit in its body style', () => {
    const parts = ['0_0', '0_1', '0_2', '1_0', '1_1', '1_2', '2_1', '2_2']
    const line = '(stroke (width 0) (type default)) (fill (type none))'
    const content = `
        ${text('OUTSIDE')}
        ${parts
            .map(
                (part) => `(symbol "PART_${part}" ${text(part)}
                    (circle (center 0 0) (radius 1${part.replace('_', '')})
                        ${line}))`
            )
            .join('\n')}`
    const drawn = (unit, convert) => {
        const { texts, ellipses } = parse(`(kicad_sch (version 20250114)
            (paper "A4") (lib_symbols (symbol "Made:PART" ${content}))
            ${place(1, { unit, convert })})`)
        const words = texts
            .filter(({ sourceType }) => sourceType === 'symbol_text')
            .map((row) => row.text)
        // The shapes follow the same rule as the texts.
        assert.deepEqual(
            ellipses.map(({ radiusX }) => radiusX),
            words
                .filter((word) => word !== 'OUTSIDE')
                .map((word) => Number('1' + word.replace('_', '')))
        )
        return words
    }

    assert.deepEqual(drawn(1, 1), ['OUTSIDE', '0_0', '0_1', '1_0', '1_1'])
    assert.deepEqual(drawn(1, 2), ['0_0', '0_2', '1_0', '1_2'])
    assert.deepEqual(drawn(2, 1), ['0_0', '0_1', '2_1'])
    assert.deepEqual(drawn(2, 2), ['0_0', '0_2', '2_2'])
})

test('a text box of a symbol keeps its text at its side of the frame', () => {
    const margins = '0.5 0.6 0.7 0.8'
    const corner = '(justify left top)'
    const opposite = '(justify right bottom)'
    // The box covers x -5 to 5 and y -5 to -1 beside the origin. A quarter turn
    // of the symbol moves it to x -5 to -1 and y -5 to 5.
    const cases = [
        ['0', 0, corner, [-4.5, -4.4, 0]],
        ['0', 0, opposite, [4.3, -1.8, 0]],
        ['0', 0, '', [0, -3, 0]],
        ['0', 90, corner, [-4.5, -1.8, 90]],
        ['90', 0, corner, [-4.5, 4.2, 90]],
        ['90', 0, opposite, [-1.7, -4.4, 90]],
        ['90', 90, corner, [-4.5, -4.4, 0]]
    ]

    for (const [rotation, angle, effects, expected] of cases) {
        const source = sheet(
            `(symbol "PART_1_1" ${textBox('WORD', { angle, effects, margins })})`,
            [rotation]
        )
        const { rectangles } = parse(source)
        const [row] = symbolTexts(source)
        const label = [rotation, angle, effects].join(' ')

        assert.deepEqual(placement(row).slice(0, 3), expected, label)
        assert.equal(rectangles.length, 1)
        assert.deepEqual(
            [rectangles[0].width, rectangles[0].height].map(Math.round),
            rotation === '0' ? [10, 4] : [4, 10],
            label
        )
        assert.equal(rectangles[0].sourceType, 'text_box')
    }
})

test('KiCad shows every text box of a symbol that is not private', () => {
    const source = sheet(`(symbol "PART_1_1"
        ${textBox('HIDDEN', { effects: '(hide yes)' })}
        ${textBox('')}
        ${textBox('PRIVATE', { mark: 'private' })})`)

    assert.deepEqual(
        symbolTexts(source).map((row) => row.text),
        ['HIDDEN']
    )
    // The frame of an empty box remains.
    assert.equal(parse(source).rectangles.length, 2)
})

test('the sheet draws symbol texts in the color and pen of the symbol', () => {
    const svg = SchematicSvgRenderer.render(
        KicadSchematicParser.parse(
            sheet(`(symbol "PART_1_1"
                (circle (center 0 0) (radius 5)
                    (stroke (width 0) (type default)) (fill (type none)))
                ${text('PLAIN')}
                ${text('BOLD', { font: '(bold yes)' })}
                ${text('OWN', { font: '(color 1 2 3 1)' })})`),
            { fileName: 'made.kicad_sch' }
        )
    )
    const drawn = (value) => {
        const [, attributes] = svg.match(
            new RegExp(`<g ([^>]*aria-label="${value}"[^>]*)>`)
        )
        return ['stroke', 'stroke-width'].map(
            (name) => attributes.match(new RegExp(` ${name}="([^"]*)"`))[1]
        )
    }

    const [, symbolColor] = svg.match(
        /class="schematic-ellipse [^>]* stroke="(var[^"]*)"/
    )

    const [color, width] = drawn('PLAIN')
    assert.equal(color, symbolColor)
    assert.deepEqual(drawn('BOLD'), [symbolColor, '0.254'])
    assert.equal(Number(width) < 0.254, true)
    assert.equal(drawn('OWN')[0], 'rgba(1,2,3,1)')
})

test('symbol texts reach CircuitJSON with their component', () => {
    const { model } = Parser.parse({
        fileName: 'made.kicad_sch',
        data: sheet(
            `(symbol "PART_1_1"
                ${text('UP', { at: '3 1 900', effects: '(justify left bottom)' })}
                ${text('MIDDLE')})`,
            ['0', '90']
        )
    })
    const components = model.filter(
        ({ type }) => type === 'schematic_component'
    )
    const rows = model.filter(
        ({ type, text: value }) =>
            type === 'schematic_text' && ['UP', 'MIDDLE'].includes(value)
    )

    assert.equal(components.length, 2)
    assert.deepEqual(
        rows.map((row) => [
            row.text,
            row.anchor,
            // Rows turn clockwise, so a text that reads upwards has 270 degrees.
            row.rotation,
            row.font_size,
            row.schematic_component_id
        ]),
        [
            ['UP', 'bottom_left', 270, 1.27],
            ['MIDDLE', 'center', 0, 1.27],
            ['UP', 'bottom_right', 0, 1.27],
            ['MIDDLE', 'center', 270, 1.27]
        ].map((expected, index) => [
            ...expected,
            components[index < 2 ? 0 : 1].schematic_component_id
        ])
    )
    // No symbol text shares its id with another text or with a field.
    const ids = model
        .filter(({ type }) => type === 'schematic_text')
        .map((row) => row.schematic_text_id)
    for (const { schematic_text_id: id } of rows) {
        assert.equal(ids.filter((other) => other === id).length, 1)
    }
})
