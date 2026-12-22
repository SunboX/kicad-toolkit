// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadModExporter,
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const { child, children } = SExpressionTree

/**
 * Builds the row of a made-up text.
 * @param {string} text Shown characters.
 * @param {object} [fields] Further fields.
 * @returns {object}
 */
function textRow(text, fields = {}) {
    return {
        type: 'pcb_copper_text',
        pcb_copper_text_id: 'text_' + text,
        pcb_component_id: 'pcb_u1',
        text,
        font_size: 1.2,
        anchor_position: { x: 11, y: 7 },
        anchor_alignment: 'center',
        layer: 'top',
        ccw_rotation: 0,
        is_mirrored: false,
        ...fields
    }
}

/**
 * Builds a made-up board of four layers with one part.
 * @param {object[]} texts Rows of texts.
 * @returns {object[]}
 */
function boardRows(texts) {
    return [
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 10, y: 5 },
            width: 30,
            height: 20,
            thickness: 1.6,
            num_layers: 4
        },
        { type: 'source_component', source_component_id: 'u1', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'pcb_u1',
            source_component_id: 'u1',
            center: { x: 10, y: 5 },
            layer: 'top',
            rotation: 0,
            width: 4,
            height: 4
        },
        ...texts
    ]
}

/**
 * Decodes the KiCad tree of an exported file.
 * @param {{ bytes: Uint8Array }} entry Exported file.
 * @returns {Array}
 */
function tree(entry) {
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/**
 * Exports rows as a KiCad board.
 * @param {object[]} rows Rows.
 * @returns {Array}
 */
function boardOf(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows)
    return tree(entries.find(({ path }) => path.endsWith('.kicad_pcb')))
}

/**
 * Lists the layers of the texts of a node by their characters.
 * @param {Array} node Board or footprint.
 * @param {string} type Node name of the texts.
 * @param {number} place Place of the characters in the node.
 * @returns {Record<string, string[]>}
 */
function layersOf(node, type, place) {
    return Object.fromEntries(
        children(node, type).map((text) => [
            text[place],
            child(text, 'layer').slice(1)
        ])
    )
}

test('copper texts of parts reach the footprint on their layer', () => {
    const rows = boardRows([
        textRow('TOP'),
        textRow('BOT', { layer: 'bottom', is_mirrored: true }),
        textRow('MID', { layer: 'inner2' }),
        textRow('NAMED', { layer: 'inner1', source_layer: 'In2.Cu' })
    ])
    const expected = {
        TOP: ['F.Cu'],
        BOT: ['B.Cu'],
        MID: ['In2.Cu'],
        NAMED: ['In2.Cu']
    }
    const board = boardOf(rows)
    const [placed] = children(board, 'footprint')
    const library = tree(CircuitJsonKicadModExporter.export(rows).entry)

    assert.deepEqual(layersOf(placed, 'fp_text', 2), expected)
    assert.deepEqual(layersOf(library, 'fp_text', 2), expected)
    assert.deepEqual(children(board, 'gr_text'), [])
})

test('copper texts of parts keep their place, size, and look', () => {
    const [placed] = children(
        boardOf(
            boardRows([
                textRow('A', {
                    layer: 'bottom',
                    is_mirrored: true,
                    ccw_rotation: 30,
                    stroke_width: 0.2,
                    anchor_alignment: 'bottom_left'
                }),
                textRow('B', { is_hidden: true })
            ])
        ),
        'footprint'
    )
    const [shown, hidden] = children(placed, 'fp_text')
    const effects = child(shown, 'effects')
    const font = child(effects, 'font')

    assert.deepEqual(child(shown, 'at').slice(1).map(Number), [1, -2, 30])
    assert.deepEqual(child(font, 'size').slice(1).map(Number), [1.2, 1.2])
    assert.equal(Number(child(font, 'thickness')[1]), 0.2)
    assert.deepEqual(child(effects, 'justify').slice(1), [
        'left',
        'bottom',
        'mirror'
    ])
    assert.equal(child(child(hidden, 'effects'), 'hide')[1], 'yes')
    assert.notEqual(child(shown, 'uuid')[1], child(hidden, 'uuid')[1])
})

test('copper texts without a part belong to the board', () => {
    const board = boardOf(
        boardRows(
            [
                textRow('TOP'),
                textRow('BOT', { layer: 'bottom' }),
                textRow('MID', { layer: 'inner1' })
            ].map(({ pcb_component_id, ...row }) => row)
        )
    )

    assert.deepEqual(layersOf(board, 'gr_text', 1), {
        TOP: ['F.Cu'],
        BOT: ['B.Cu'],
        MID: ['In1.Cu']
    })
    assert.deepEqual(
        children(children(board, 'footprint')[0], 'fp_text').map(
            (text) => text[2]
        ),
        []
    )
})

test('letters that are holes in a filled frame stay so', () => {
    const { pcb_component_id, ...free } = textRow('FREE', {
        is_knockout: true
    })
    const board = boardOf(
        boardRows([
            textRow('U1', { is_knockout: true, source_text_kind: 'reference' }),
            textRow('PART', { layer: 'inner1', is_knockout: true }),
            textRow('SILK', {
                type: 'pcb_silkscreen_text',
                pcb_silkscreen_text_id: 'silk',
                is_knockout: true
            }),
            textRow('PLAIN'),
            free
        ])
    )
    const [placed] = children(board, 'footprint')
    const reference = children(placed, 'property').find(
        (property) => property[1] === 'Reference'
    )

    assert.deepEqual(child(reference, 'layer').slice(1), ['F.Cu', 'knockout'])
    assert.deepEqual(layersOf(placed, 'fp_text', 2), {
        PART: ['In1.Cu', 'knockout'],
        SILK: ['F.SilkS', 'knockout'],
        PLAIN: ['F.Cu']
    })
    assert.deepEqual(layersOf(board, 'gr_text', 1), {
        FREE: ['F.Cu', 'knockout']
    })
})

test('texts of KiCad boards tell that their letters are holes', () => {
    const font = '(effects (font (size 1 1) (thickness 0.15)))'
    const layers = ['F.Cu', 'F.SilkS', 'B.SilkS', 'F.Fab']
    const text = (kind, name, layer, more) =>
        `(${kind} "${name}" (at 0 0) (layer "${layer}"${more}) ${font})`
    const texts = layers.flatMap((layer, index) => [
        text('fp_text user', 'H' + index, layer, ' knockout'),
        text('fp_text user', 'P' + index, layer, '')
    ])
    const rows = [
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(
                FakeKicadBoard.withNodes(
                    [
                        `(footprint "Made:Mark" (layer "F.Cu") (at 10 20)
                            (property "Reference" "H9" (at 0 -3)
                                (layer "F.SilkS" knockout) ${font})
                            ${texts.join(' ')})`,
                        text('gr_text', 'H8', 'F.SilkS', ' knockout'),
                        text('gr_text', 'P8', 'F.SilkS', '')
                    ].join('\n')
                )
            )
        )
    ].filter((row) => /^[HP]\d$/u.test(row.text))

    assert.equal(rows.length, 11)
    for (const row of rows) {
        assert.equal(
            row.is_knockout,
            row.text.startsWith('H') ? true : undefined,
            row.text
        )
    }
})

test('texts of KiCad boards name a font of their own', () => {
    const text = (kind, name, face) =>
        `(${kind} "${name}" (at 0 0) (layer "F.SilkS")
            (effects (font ${face} (size 1 1) (thickness 0.15))))`
    const rows = [
        ...KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(
                FakeKicadBoard.withNodes(
                    [
                        `(footprint "Made:Mark" (layer "F.Cu") (at 10 20)
                            ${text('property "Reference"', 'T1', '(face "Made Sans")')}
                            ${text('fp_text user', 'T2', '(face "Made Sans")')}
                            ${text('fp_text user', 'T3', '')})`,
                        text('gr_text', 'T4', '(face "Made Sans")'),
                        text('gr_text', 'T5', '')
                    ].join('\n')
                )
            )
        )
    ].filter((row) => /^T\d$/u.test(row.text))

    assert.deepEqual(
        rows
            .map((row) => [row.text, row.source_font_face])
            .sort(([left], [right]) => left.localeCompare(right)),
        [
            ['T1', 'Made Sans'],
            ['T2', 'Made Sans'],
            ['T3', undefined],
            ['T4', 'Made Sans'],
            ['T5', undefined]
        ]
    )
})
