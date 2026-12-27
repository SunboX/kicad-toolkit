// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadSchematicTextPlacement } from '../../src/core/kicad/KicadSchematicTextPlacement.mjs'
import { applySymbolFieldPlacement } from '../../src/ui/SchematicSvgTextMetrics.mjs'

/**
 * Tells on which side of its anchor a field is drawn.
 * @param {object} symbolField Field transform metadata.
 * @returns {{ drawn: string, expected: string }}
 */
function sideOfAnchor(symbolField) {
    const anchor = { x: 97, y: 98 }
    const text = { ...anchor, symbolField }
    const center = applySymbolFieldPlacement(text, {
        ...anchor,
        value: 'GENERIC',
        sizeX: 1.27,
        sizeY: 1.27
    })
    const { isUpwards, hAlign } = KicadSchematicTextPlacement.of(
        text,
        symbolField
    )
    const offset = isUpwards ? anchor.y - center.y : center.x - anchor.x
    return { drawn: offset > 0 ? 'left' : 'right', expected: hAlign }
}

test('SchematicSvgRenderer aligns fields of turned and mirrored symbols like the parser', () => {
    for (const symbolRotation of [0, 90, 180, 270]) {
        for (const symbolMirror of ['', 'x', 'y']) {
            for (const textRotation of [0, 90]) {
                for (const hAlign of ['left', 'right']) {
                    const field = {
                        symbolX: 100,
                        symbolY: 100,
                        symbolRotation,
                        symbolMirror,
                        textRotation,
                        hAlign,
                        vAlign: 'center'
                    }
                    const { drawn, expected } = sideOfAnchor(field)
                    assert.equal(drawn, expected, JSON.stringify(field))
                }
            }
        }
    }
})
