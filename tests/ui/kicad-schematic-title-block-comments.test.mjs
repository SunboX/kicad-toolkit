// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/legacy-parser.mjs'
import { SchematicSvgRenderer } from '../../src/legacy-renderers.mjs'

/**
 * Encodes KiCad source text.
 * @param {string} source KiCad source.
 * @returns {Uint8Array}
 */
function bytesFor(source) {
    return new TextEncoder().encode(source)
}

/**
 * Lists rendered title-block comments with the first vertical coordinate of
 * their stroke glyphs, in document order.
 * @param {string} svg Rendered schematic SVG.
 * @returns {{ label: string, y: number }[]}
 */
function renderedComments(svg) {
    const pattern =
        /<g class="[^"]*sheet-title-comment[^"]*" aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/g>/gu
    return [...svg.matchAll(pattern)].map((match) => {
        const coordinates = /M\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/u.exec(match[2])
        return { label: match[1], y: Number(coordinates?.[2]) }
    })
}

test('SchematicSvgRenderer draws KiCad title-block comments 1 to 4 stacked upwards', () => {
    const document = KicadParser.parseArrayBuffer(
        'generic-comments.kicad_sch',
        bytesFor(`(kicad_sch
            (version 20250114)
            (paper "A4")
            (title_block
                (title "Generic Board")
                (company "Generic Company")
                (comment 1 "Note one")
                (comment 2 "Note two")
                (comment 3 "Note three")
                (comment 4 "Note four")
            )
        )`)
    )

    const comments = renderedComments(SchematicSvgRenderer.render(document))

    assert.deepEqual(
        comments.map((comment) => comment.label),
        ['Note one', 'Note two', 'Note three', 'Note four']
    )
    for (let index = 1; index < comments.length; index += 1) {
        assert.ok(
            comments[index].y < comments[index - 1].y,
            `${comments[index].label} sits above ${comments[index - 1].label}`
        )
    }
})

/**
 * Returns one rendered title-block text group by class modifier.
 * @param {string} svg Rendered schematic SVG.
 * @param {string} className Class name inside the group's class list.
 * @returns {{ strokeWidth: number, body: string }}
 */
function titleGroup(svg, className) {
    const pattern = new RegExp(
        `<g class="[^"]*\\b${className}\\b[^"]*"[^>]*stroke-width="([\\d.]+)"[^>]*>([\\s\\S]*?)</g></g>`,
        'u'
    )
    const match = pattern.exec(svg)
    assert.ok(match, 'missing title-block text ' + className)
    return { strokeWidth: Number(match[1]), body: match[2] }
}

/**
 * Counts two-point strokes that run exactly vertically.
 * @param {string} body Rendered stroke markup.
 * @returns {number}
 */
function verticalStrokeCount(body) {
    return [
        ...body.matchAll(
            /d="M (-?[\d.]+) (-?[\d.]+) L (-?[\d.]+) (-?[\d.]+)"/gu
        )
    ].filter((match) => match[1] === match[3] && match[2] !== match[4]).length
}

test('SchematicSvgRenderer emphasizes company, title and revision like the KiCad worksheet', () => {
    const document = KicadParser.parseArrayBuffer(
        'generic-emphasis.kicad_sch',
        bytesFor(`(kicad_sch
            (version 20250114)
            (paper "A4")
            (title_block
                (title "Generic Board")
                (rev "B")
                (company "Generic Company")
            )
        )`)
    )
    const svg = SchematicSvgRenderer.render(document)
    const company = titleGroup(svg, 'sheet-title-value--company')
    const title = titleGroup(svg, 'sheet-title-value--title')
    const revision = titleGroup(svg, 'sheet-title-value--revision')
    const sheetLabel =
        /<g class="sheet-title-label"[^>]*aria-label="Sheet: \/"[^>]*stroke-width="([\d.]+)"[^>]*>([\s\S]*?)<\/g><\/g>/u.exec(
            svg
        )

    const normalWidth = Number(sheetLabel[1])
    assert.ok(company.strokeWidth > normalWidth, 'company is bold')
    assert.ok(revision.strokeWidth > normalWidth, 'revision is bold')
    assert.ok(title.strokeWidth > company.strokeWidth, 'larger title is bold')
    assert.ok(verticalStrokeCount(sheetLabel[2]) > 0, 'upright label stems')
    assert.equal(verticalStrokeCount(title.body), 0, 'title glyphs are slanted')
})
