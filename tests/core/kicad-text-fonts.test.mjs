// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'

const { child, children } = SExpressionTree

/** What KiCad notes beside the size of a font, and what rows tell about it. */
const STYLES = [
    ['', {}],
    ['(face "Arial")', { source_font_face: 'Arial' }],
    ['(bold yes)', { is_bold: true }],
    ['(italic yes)', { is_italic: true }],
    ['bold italic', { is_bold: true, is_italic: true }],
    ['(bold no) (italic no)', {}],
    [
        '(face "Made Font") (bold yes) (italic yes)',
        { source_font_face: 'Made Font', is_bold: true, is_italic: true }
    ]
]
const STYLE_FIELDS = [
    'source_font_face',
    'is_bold',
    'is_italic',
    'line_spacing',
    'is_stroke_width_derived'
]

/**
 * Writes the texts and fields of a footprint and of a board with one font.
 * @param {string} font Entries of the font node.
 * @returns {Record<string, string>}
 */
function boardItems(font) {
    const look = `(at 2 1 0) (layer "F.SilkS") (effects (font ${font}))`
    const inPart = (content) =>
        `(footprint "made" (layer "F.Cu") (at 30 20 0) ${content}
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu")))`
    return {
        text: inPart(`(fp_text user "7L" ${look})`),
        reference: inPart(`(property "Reference" "7L" ${look})`),
        value: inPart(`(property "Value" "7L" ${look})`),
        dimension: inPart(`(dimension (type leader) (layer "F.SilkS")
            (pts (xy 6 14) (xy 7 12))
            (format (units 0) (units_format 0) (precision 2)
                (override_value "7L"))
            (style (thickness 0.15) (arrow_length 0.8) (text_position_mode 2))
            (gr_text "7L" ${look}))`),
        board: `(gr_text "7L" ${look})`
    }
}

/**
 * Reads a made-up file.
 * @param {string} ending Ending of the file.
 * @param {string} source Content of the file.
 * @returns {object[]}
 */
function read(ending, source) {
    return KicadParser.parseArrayBuffer(
        'fake.' + ending,
        new TextEncoder().encode(source).buffer
    )
}

/**
 * Reads a made-up board.
 * @param {string} body Items of the board.
 * @returns {object[]}
 */
function readBoard(body) {
    return read(
        'kicad_pcb',
        `(kicad_pcb (version 20260206)
            (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user))
            ${body})`
    )
}

/**
 * Reads a made-up library with one symbol that shows a field and a text.
 * @param {string} font Entries of the font node.
 * @returns {object[]}
 */
function readLibrary(font) {
    return read(
        'kicad_sym',
        `(kicad_symbol_lib (version 20231120) (generator "made")
            (symbol "PART" (exclude_from_sim no) (in_bom yes) (on_board yes)
                (property "Reference" "U" (at 0 5 0)
                    (effects (font ${font})))
                (property "Value" "PART" (at 0 7 0)
                    (effects (font (size 1.27 1.27)) (hide yes)))
                (symbol "PART_0_1"
                    (rectangle (start -4 3) (end 4 -3)
                        (stroke (width 0.2) (type default)) (fill (type none)))
                    (text "7L" (at 0 0 0) (effects (font ${font}))))
                (symbol "PART_1_1"
                    (pin input line (at -6 0 0) (length 2)
                        (name "A" (effects (font (size 1.27 1.27))))
                        (number "1" (effects (font (size 1.27 1.27))))))))`
    )
}

/**
 * Finds the row of a text.
 * @param {object[]} rows Rows.
 * @param {string} [text] Text.
 * @returns {object}
 */
function textRow(rows, text = '7L') {
    return rows.find((row) => row.text === text)
}

/**
 * Picks what a row tells about its font.
 * @param {object} row Text row.
 * @returns {object}
 */
function styleOf(row) {
    return Object.fromEntries(
        STYLE_FIELDS.filter((name) => name in row).map((name) => [
            name,
            row[name]
        ])
    )
}

/**
 * Exports rows and reads the file with an ending.
 * @param {object[]} rows Rows.
 * @param {string} ending Ending of the file.
 * @returns {Array}
 */
function exported(rows, ending) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows)
    const { bytes } = entries.find(({ path }) => path.endsWith('.' + ending))
    return SExpressionParser.parse(new TextDecoder().decode(bytes))
}

/**
 * Lists the font nodes of all items that show a text, in any depth.
 * @param {Array} node Exported node.
 * @param {string} [text] Text.
 * @returns {Array[]}
 */
function fontsOf(node, text = '7L') {
    const own = node.slice(1, 3).includes(text)
        ? [child(child(node, 'effects'), 'font')].filter(Boolean)
        : []
    return [
        ...own,
        ...node.filter(Array.isArray).flatMap((item) => fontsOf(item, text))
    ]
}

/**
 * Builds the entries that a font node has for the fields of a row.
 * @param {object} style Fields of the row.
 * @returns {Array[]}
 */
function styleNodes(style) {
    return [
        ...(style.source_font_face ? [['face', style.source_font_face]] : []),
        ...(style.is_bold ? [['bold', 'yes']] : []),
        ...(style.is_italic ? [['italic', 'yes']] : [])
    ]
}

/**
 * Picks the entries of a font node beside size and pen.
 * @param {Array} font Font node.
 * @returns {Array[]}
 */
function writtenStyle(font) {
    return font
        .slice(1)
        .filter(([name]) => !['size', 'thickness'].includes(name))
}

test('texts and fields of boards keep their font on the way to KiCad', () => {
    for (const [style, fields] of STYLES) {
        const items = boardItems(`(size 1.2 1) (thickness 0.15) ${style}`)
        for (const [kind, item] of Object.entries(items)) {
            const rows = readBoard(item)
            assert.deepEqual(styleOf(textRow(rows)), fields, kind + style)

            const [font] = fontsOf(exported(rows, 'kicad_pcb'))
            assert.deepEqual(writtenStyle(font), styleNodes(fields), kind)
            assert.deepEqual(child(font, 'size'), ['size', 1.2, 1], kind)
            assert.deepEqual(
                child(font, 'thickness'),
                ['thickness', 0.15],
                kind
            )
        }
    }
})

test('the distance of lines comes back unless it is the usual one', () => {
    for (const [spacing, written] of [
        ['(line_spacing 1.5)', ['line_spacing', 1.5]],
        ['(line_spacing 1)', undefined]
    ]) {
        const { text } = boardItems(`(size 1 1) (thickness 0.1) ${spacing}`)
        const [font] = fontsOf(exported(readBoard(text), 'kicad_pcb'))
        assert.deepEqual(child(font, 'line_spacing'), written)
    }
})

test('KiCad derives the pen of texts that state none', () => {
    for (const [font, pen] of [
        ['(size 1 1)', 0.125],
        ['(size 2 1)', 0.125],
        ['(size 1 1) (thickness 0)', 0.125],
        ['(size 1 1) (bold yes)', 0.2],
        // The pen is at most a quarter of the smaller side of the letters.
        ['(size 1 2) (bold yes)', 0.25]
    ]) {
        for (const [kind, item] of Object.entries(boardItems(font))) {
            const rows = readBoard(item)
            const row = textRow(rows)
            assert.equal(row.stroke_width, pen, kind + font)
            assert.equal(row.is_stroke_width_derived, true, kind + font)

            // KiCad moves a text sideways when its font states the pen.
            const [written] = fontsOf(exported(rows, 'kicad_pcb'))
            assert.equal(child(written, 'thickness'), undefined, kind + font)
        }
    }
})

test('texts and fields of symbols keep their font on the way to KiCad', () => {
    for (const [style, fields] of STYLES) {
        for (const pen of [0, 0.3]) {
            const rows = readLibrary(
                `(size 1.27 1.27) ${pen ? `(thickness ${pen})` : ''} ${style}`
            )
            const library = exported(rows, 'kicad_sym')
            for (const text of ['7L', 'U']) {
                const row = textRow(rows, text)
                assert.deepEqual(styleOf(row), fields, text + style)
                assert.equal(
                    row.stroke_width,
                    pen || (fields.is_bold ? 0.254 : undefined),
                    text + style
                )

                const [symbol] = children(library, 'symbol')
                const [font] = fontsOf(symbol, text)
                assert.deepEqual(writtenStyle(font), styleNodes(fields), text)
                assert.equal(
                    Number(child(font, 'thickness')?.[1] ?? 0),
                    row.stroke_width ?? 0,
                    text + style
                )
            }
        }
    }
})
