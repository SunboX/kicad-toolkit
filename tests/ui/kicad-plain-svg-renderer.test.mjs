// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadParser,
    KicadPlainSvgRenderer,
    PcbSvgRenderer,
    SchematicSvgRenderer
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const METADATA = /<metadata id="([^"]*)"[^>]*>[^<]*<\/metadata>/gu

/**
 * Checks that a plain drawing lacks nothing but the metadata.
 * @param {string} plain Plain drawing.
 * @param {string} complete Drawing of the same view with its metadata.
 * @param {string[]} ids Metadata of the complete drawing.
 * @returns {void}
 */
function assertOnlyMetadataMissing(plain, complete, ids) {
    assert.deepEqual(
        [...complete.matchAll(METADATA)].map((match) => match[1]),
        ids
    )
    assert.equal(plain, complete.replaceAll(METADATA, ''))
    assert.doesNotMatch(plain, /<metadata/u)
    // Hosts select elements by these attributes.
    assert.match(plain, / data-net="/u)
    assert.match(plain, / data-component="U1"/u)
}

test('KicadPlainSvgRenderer draws a board without its metadata', () => {
    const model = KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withPart())
    )
    const views = [undefined, {}, { includedLayerKeys: ['F.Cu'] }]
    for (const side of ['front', 'back']) {
        views.push({ side }, { side, includeOppositeCopper: true })
    }
    for (const view of views) {
        assertOnlyMetadataMissing(
            KicadPlainSvgRenderer.renderPcb(model, view),
            PcbSvgRenderer.render(model, view),
            ['pcb-semantic-metadata']
        )
    }
    assert.equal(
        KicadPlainSvgRenderer.renderPcb(null),
        PcbSvgRenderer.renderEmpty()
    )
})

test('KicadPlainSvgRenderer draws a sheet without its metadata', () => {
    const sheet = `(kicad_sch (version 20231120) (generator "made") (paper "A4")
        (lib_symbols (symbol "Made:Part"
            (property "Reference" "U" (at 0 5 0))
            (symbol "Part_1_1"
                (rectangle (start -2.54 2.54) (end 2.54 -2.54)
                    (stroke (width 0) (type default)) (fill (type none)))
                (pin input line (at -5.08 0 0) (length 2.54)
                    (name "IN") (number "1")))))
        (wire (pts (xy 40 50) (xy 54.92 50))
            (stroke (width 0) (type default)) (uuid "wire"))
        (label "SIG" (at 40 50 0) (effects (font (size 1.27 1.27))) (uuid "label"))
        (text "Rev \${REVISION}" (at 40 60 0)
            (effects (font (size 1.27 1.27))) (uuid "text"))
        (symbol (lib_id "Made:Part") (at 60 50 0) (unit 1) (uuid "part")
            (property "Reference" "U1" (at 60 44 0))
            (pin "1" (uuid "pin"))))`
    const model = KicadParser.parseArrayBuffer(
        'made.kicad_sch',
        new TextEncoder().encode(sheet).buffer
    )
    const views = [undefined, {}, { projectParameters: { REVISION: 'B' } }]
    for (const view of views) {
        assertOnlyMetadataMissing(
            KicadPlainSvgRenderer.renderSchematic(model, view),
            SchematicSvgRenderer.render(model, view),
            ['schematic-semantic-metadata', 'schematic-render-ops-metadata']
        )
    }
    assert.match(
        KicadPlainSvgRenderer.renderSchematic(model, views.at(-1)),
        / aria-label="Rev B"/u
    )
    assert.equal(
        KicadPlainSvgRenderer.renderSchematic(null),
        SchematicSvgRenderer.renderEmpty()
    )
})
