// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadParser,
    KicadPlainSvgRenderer,
    KicadWorksheetParser,
    SchematicSvgRenderer
} from '../../src/extensions.mjs'

const renderers = [
    KicadPlainSvgRenderer.renderSchematic,
    SchematicSvgRenderer.render
]
const layout = KicadWorksheetParser.parse(`(kicad_wks
    (setup (right_margin 4) (bottom_margin 6))
    (tbtext "Overlay \${TITLE} \${LABEL}" (pos 20 8))
    (line (start 5 1) (end 12 1)))`)

/**
 * Builds a schematic with optional project worksheet and stored visibility.
 * @param {string} [items] Worksheet items. An empty string represents a blank project layout.
 * @param {string} [paper] Paper format.
 * @returns {object} Native document.
 */
function page(items, paper = 'A4') {
    const model = KicadParser.parseArrayBuffer(
        'drawing.kicad_sch',
        new TextEncoder().encode(`(kicad_sch (version 20250114)
            (paper "${paper}") (title_block (title "Page ${paper}"))
            (text "Inside" (at 14 60 0) (effects (font (size 1 1)))))`)
    )
    const { sheet } = model.schematic
    sheet.projectParameters = { LABEL: 'Base' }
    if (items !== undefined) {
        sheet.worksheet = KicadWorksheetParser.parse(`(kicad_wks ${items})`)
        sheet.borderOn = sheet.titleBlockOn = Boolean(items)
    }
    Object.freeze(sheet)
    return model
}

test('both renderers accept a parsed layout over default, custom and blank drawing sheets', () => {
    const templateBefore = structuredClone(layout)
    for (const items of [undefined, '(tbtext "Existing" (pos 12 8))', '']) {
        const model = page(items)
        const before = structuredClone(model)
        for (const render of renderers) {
            const original = render(model)
            if (items === undefined)
                assert.match(original, /class="sheet-frame"/u)
            if (items) assert.match(original, /aria-label="Existing"/u)
            if (items === '')
                assert.doesNotMatch(original, /class="schematic-worksheet"/u)

            const svg = render(model, {
                drawingSheet: 'source',
                worksheet: layout,
                projectParameters: { LABEL: 'View' }
            })
            assert.match(svg, /aria-label="Overlay Page A4 View"/u)
            assert.match(svg, /aria-label="Inside"/u)
            assert.doesNotMatch(
                svg,
                /class="sheet-frame"|aria-label="Existing"/u
            )
            assert.equal(
                svg.includes('<metadata'),
                render === SchematicSvgRenderer.render
            )
            assert.equal(render(model), original)
        }
        assert.deepEqual(model, before)
    }
    assert.deepEqual(layout, templateBefore)
})

test('empty takes precedence and an explicitly blank layout can hide the original', () => {
    const blank = KicadWorksheetParser.parse('(kicad_wks)')
    for (const render of renderers) {
        const model = page('(tbtext "Existing" (pos 12 8))')
        const empty = render(model, { drawingSheet: 'empty' })
        assert.match(empty, /aria-label="Inside"/u)
        assert.doesNotMatch(
            empty,
            /class="schematic-worksheet"|aria-label="Existing"/u
        )
        assert.equal(
            render(model, { worksheet: layout, drawingSheet: 'empty' }),
            empty
        )
        assert.equal(render(model, { worksheet: blank }), empty)
        assert.equal(
            render(page(), { worksheet: blank }),
            render(page(), { drawingSheet: 'empty' })
        )
    }
})

test('one worksheet uses the target paper and variables on each render', () => {
    for (const render of renderers) {
        const small = render(page(''), { worksheet: layout })
        const large = render(page('', 'A3'), { worksheet: layout })
        assert.match(small, /aria-label="Overlay Page A4 Base"/u)
        assert.match(small, /x1="288" y1="203" x2="281" y2="203"/u)
        assert.match(large, /aria-label="Overlay Page A3 Base"/u)
        assert.match(large, /x1="411" y1="290" x2="404" y2="290"/u)
    }
})
