// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSchematicSymbolTransform } from './KicadSchematicSymbolTransform.mjs'

const OPPOSITES = Object.freeze({
    left: 'right',
    right: 'left',
    top: 'bottom',
    bottom: 'top'
})

/**
 * Tells how KiCad draws a text on a sheet. Every text there reads to the right
 * or upwards, whatever angle the file states.
 */
export class KicadSchematicTextPlacement {
    /**
     * Resolves the direction and the alignment of a text. The box of a field
     * turns and mirrors with its symbol, while its letters stay readable. So
     * the text may start on the other side of its anchor than the file states.
     * @param {Record<string, any>} text Native text of a sheet.
     * @param {{ hAlign: string, vAlign: string }} stated Alignment that the file states.
     * @returns {{ isUpwards: boolean, hAlign: string, vAlign: string }}
     */
    static of(text, { hAlign, vAlign }) {
        const { symbolField } = text
        if (!symbolField) {
            const upright = Math.sin(
                KicadSchematicTextPlacement.#radians(text.rotation)
            )
            return {
                isUpwards: Math.abs(upright) > Math.SQRT1_2,
                hAlign,
                vAlign
            }
        }

        // Directions in the symbol, which counts upwards.
        const radians = KicadSchematicTextPlacement.#radians(
            symbolField.textRotation
        )
        const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
        const [reading, rising] = [
            { x: cos, y: sin },
            { x: -sin, y: cos }
        ].map((direction) =>
            KicadSchematicSymbolTransform.point(direction, {
                x: 0,
                y: 0,
                rotation: symbolField.symbolRotation,
                mirror: symbolField.symbolMirror
            })
        )
        const isUpwards = Math.abs(reading.y) > Math.abs(reading.x)
        const isReversed = isUpwards ? reading.y > 0 : reading.x < 0
        const isOverturned = isUpwards ? rising.x > 0 : rising.y > 0
        return {
            isUpwards,
            hAlign: (isReversed && OPPOSITES[hAlign]) || hAlign,
            vAlign: (isOverturned && OPPOSITES[vAlign]) || vAlign
        }
    }

    /**
     * Combines two alignments to the anchor of a CircuitJSON text.
     * @param {{ hAlign: string, vAlign: string }} alignment Horizontal and vertical alignment.
     * @returns {string}
     */
    static anchor({ hAlign, vAlign }) {
        const vertical = vAlign === 'middle' ? 'center' : vAlign
        return vertical === 'center' && hAlign === 'center'
            ? 'center'
            : `${vertical}_${hAlign}`
    }

    /**
     * Converts an angle.
     * @param {unknown} rotation Angle in degrees.
     * @returns {number}
     */
    static #radians(rotation) {
        return ((Number(rotation) || 0) * Math.PI) / 180
    }
}

Object.freeze(KicadSchematicTextPlacement.prototype)
Object.freeze(KicadSchematicTextPlacement)
