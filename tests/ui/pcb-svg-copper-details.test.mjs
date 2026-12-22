// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { SExpressionParser } from '../../src/extensions.mjs'
import { KicadPcbDrawingParser } from '../../src/core/kicad/KicadPcbDrawingParser.mjs'
import { PcbSvgRenderer } from '../../src/ui/PcbSvgRenderer.mjs'

/**
 * Renders the drawings of a made-up board.
 * @param {string[]} items Items of the board.
 * @param {'front' | 'back'} [side] Shown side.
 * @returns {string}
 */
function render(items, side = 'front') {
    const root = SExpressionParser.parse(`(kicad_pcb ${items.join('\n')})`)
    const { drawings } = KicadPcbDrawingParser.parseBoardItems(root)
    return PcbSvgRenderer.render(
        {
            title: 'Made-up drawings',
            bounds: {
                minX: 0,
                minY: 0,
                maxX: 30,
                maxY: 30,
                width: 30,
                height: 30
            },
            outlines: [],
            drawings,
            pads: [],
            texts: []
        },
        { side }
    )
}

/**
 * Counts the lines that the path of a drawing starts.
 * @param {string} svg SVG.
 * @param {string} name Class of the drawing.
 * @returns {number[]}
 */
const starts = (svg, name) =>
    [
        ...svg.matchAll(
            new RegExp(`<path class="${name}[^>]+ d="([^"]+)"`, 'gu')
        )
    ].map(([, path]) => path.match(/M /gu).length)

/** Verifies that a dashed shape stays one element, so it is picked as one. */
test('dashed shapes are one path with a gap after every dash', () => {
    const svg = render([
        '(gr_line (start 4 3) (end 22 3) (stroke (width 0.4) (type dash)) (layer "F.Cu"))',
        '(gr_circle (center 9 9) (end 14 9) (stroke (width 0.4) (type dash)) (fill yes) (layer "F.SilkS"))'
    ])

    assert.deepEqual(starts(svg, 'pcb-drawing pcb-drawing--copper'), [3])
    assert.deepEqual(starts(svg, 'pcb-drawing pcb-drawing--silk'), [6])
    assert.doesNotMatch(svg, /<(?:line|circle) class="pcb-drawing/u)
})

/** Verifies that closed shapes state whether they are filled. */
test('shapes without a filling say so', () => {
    const shape = (fill) =>
        render([
            `(gr_circle (center 9 9) (end 14 9) (stroke (width 0.4) (type solid)) (fill ${fill}) (layer "F.SilkS"))`
        ]).match(/<circle class="pcb-drawing[^>]+>/u)[0]

    assert.match(shape('no'), / fill="none"/u)
    assert.doesNotMatch(shape('yes'), / fill="none"/u)
})

/** Verifies the bars of codes, which name their layer for the colors. */
test('barcodes and targets show what KiCad draws', () => {
    for (const [side, view, kind] of [
        ['F.Cu', 'front', 'copper'],
        ['B.SilkS', 'back', 'silk']
    ]) {
        const svg = render(
            [
                `(barcode (at 10 10 0) (layer "${side}") (size 7 7) (text "A") (text_height 1) (type qr) (ecc_level L) (hide no) (knockout no))`,
                `(target plus (at 22 22) (size 3) (width 0.2) (layer "${side}"))`
            ],
            view
        )

        assert.match(
            svg,
            new RegExp(
                `<path class="pcb-barcode__bars pcb-barcode__bars--${kind}"[^>]+data-layer="${side.replace('.', '\\.')}"[^>]+fill-rule="evenodd"`,
                'u'
            )
        )
        // The letter below the code, and the ring with its cross.
        assert.equal(starts(svg, `pcb-drawing pcb-drawing--${kind}`).at(-1), 3)
    }
})
