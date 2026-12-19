// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { KicadParser } from '../../src/core/kicad/KicadParser.mjs'
import { KicadSchematicParser } from '../../src/core/kicad/KicadSchematicParser.mjs'
import { SchematicSvgRenderer } from '../../src/ui/SchematicSvgRenderer.mjs'

const CLEAR = 'rgba(0,0,0,0)'

/**
 * Builds a fake sheet whose graphics all share one stroke.
 * @param {string} color Stored color node or an empty string.
 * @param {number} [width] Stored stroke width.
 * @returns {string}
 */
function sheetSource(color, width = 0) {
    const stroke = `(stroke (width ${width}) (type default) ${color})`
    return `
        (kicad_sch (version 20211123) (generator eeschema)
            (uuid 10000000-0000-0000-0000-000000000000) (paper "A4")
            (wire (pts (xy 20 20) (xy 60 20)) ${stroke}
                (uuid 10000000-0000-0000-0000-000000000001))
            (bus (pts (xy 20 30) (xy 60 30)) ${stroke}
                (uuid 10000000-0000-0000-0000-000000000002))
            (polyline (pts (xy 20 40) (xy 60 40)) ${stroke}
                (uuid 10000000-0000-0000-0000-000000000003))
            (rectangle (start 20 50) (end 60 60) ${stroke} (fill (type none))
                (uuid 10000000-0000-0000-0000-000000000004))
            (circle (center 80 40) (radius 5) ${stroke} (fill (type none))
                (uuid 10000000-0000-0000-0000-000000000005))
            (arc (start 80 60) (mid 85 55) (end 90 60) ${stroke}
                (fill (type none))
                (uuid 10000000-0000-0000-0000-000000000006)))`
}

/**
 * Draws a fake sheet with the native renderer.
 * @param {string} source Sheet source.
 * @returns {string}
 */
function draw(source) {
    return SchematicSvgRenderer.render(
        KicadSchematicParser.parse(source, { fileName: 'fake.kicad_sch' })
    )
}

/**
 * Returns the drawn graphics rows of a fake sheet.
 * @param {string} source Sheet source.
 * @returns {object[]}
 */
function graphicRows(source) {
    return KicadParser.parseArrayBuffer(
        'fake.kicad_sch',
        new TextEncoder().encode(source)
    ).filter((row) =>
        [
            'schematic_line',
            'schematic_rect',
            'schematic_circle',
            'schematic_arc'
        ].includes(row.type)
    )
}

test('strokes without a chosen color draw like strokes without a color', () => {
    const unspecified = draw(sheetSource('(color 0 0 0 0)'))

    assert.equal(unspecified.includes(CLEAR), false)
    assert.equal(unspecified, draw(sheetSource('')))
})

test('chosen stroke colors stay as they are', () => {
    const black = draw(sheetSource('(color 0 0 0 1)'))
    const faint = draw(sheetSource('(color 200 0 0 0.25)'))

    assert.equal(black.includes('stroke="rgba(0,0,0,1)"'), true)
    assert.equal(faint.includes('stroke="rgba(200,0,0,0.25)"'), true)
})

test('CircuitJSON carries the default stroke of KiCad graphics', () => {
    const rows = graphicRows(sheetSource('(color 0 0 0 0)'))

    // The wire becomes a trace, which has no stroke of its own.
    assert.equal(rows.length, 5)
    for (const row of rows) {
        assert.equal(row.stroke_width, 0.15, row.type)
        assert.notEqual(row.color, CLEAR, row.type)
    }
    assert.equal(
        graphicRows(sheetSource('', 0.5)).every(
            (row) => row.stroke_width === 0.5
        ),
        true
    )
})
