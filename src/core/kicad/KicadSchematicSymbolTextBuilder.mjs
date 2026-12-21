// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSchematicSymbolTransform } from './KicadSchematicSymbolTransform.mjs'
import { KicadSymbolTextParser } from './KicadSymbolTextParser.mjs'
import { KicadSymbolTextPlacement } from './KicadSymbolTextPlacement.mjs'
import { KicadSymbolTextVariables } from './KicadSymbolTextVariables.mjs'
import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'

const DEFAULT_INK_COLOR = '#1f2430'
const TEXT_ANCHORS = Object.freeze({
    left: 'start',
    center: 'middle',
    right: 'end'
})

/**
 * Builds the sheet texts that belong to the drawing of placed symbols.
 */
export class KicadSchematicSymbolTextBuilder {
    /**
     * Builds the texts of one placed symbol, also those in text boxes. Texts
     * that KiCad does not draw are left out. Every text has an id of its own
     * beside the fields of the symbol.
     * @param {Array | undefined} symbol Library symbol node.
     * @param {string} ownerIndex Owner id.
     * @param {{ x: number, y: number, rotation?: number, mirror?: string }} transform Placement of the symbol.
     * @param {{ unit: number, convert: number }} selection Placed unit and body style.
     * @param {Iterable<[string, unknown]>} [fields] Names and values of the placed fields.
     * @returns {Record<string, any>[]}
     */
    static rows(symbol, ownerIndex, transform, selection, fields = []) {
        const variables = KicadSymbolTextVariables.of(fields, {
            unit: selection.unit,
            unitCount: KicadSymbolUnits.count(symbol)
        })
        return KicadSymbolUnits.nodes(symbol, selection)
            .filter(([type]) => ['text', 'text_box'].includes(type))
            .map((node, index) => ({
                ...KicadSchematicSymbolTextBuilder.#placed(node, transform),
                id: ownerIndex + ':text:' + index
            }))
            .filter((text) => !text.hidden && text.value)
            .map((text) =>
                KicadSchematicSymbolTextBuilder.#row(
                    text,
                    KicadSymbolTextVariables.expand(text.value, variables),
                    ownerIndex
                )
            )
    }

    /**
     * Places a text or the text of a box on the sheet.
     * @param {Array} node Text or text box node.
     * @param {{ x: number, y: number, rotation?: number, mirror?: string }} transform Placement of the symbol.
     * @returns {Record<string, any>}
     */
    static #placed(node, transform) {
        if (node[0] === 'text_box') {
            const box = KicadSymbolTextParser.textBox(node)
            const frame = KicadSchematicSymbolTransform.frame(box, transform)
            return {
                ...box,
                ...KicadSymbolTextPlacement.inBox(box, frame, transform)
            }
        }
        const text = KicadSymbolTextParser.text(node)
        return {
            ...text,
            ...KicadSchematicSymbolTransform.point(text.at, transform),
            ...KicadSymbolTextPlacement.ofText(text, transform)
        }
    }

    /**
     * Builds the row of a placed text.
     * @param {Record<string, any>} text Placed text.
     * @param {string} value Text with the values of its variables.
     * @param {string} ownerIndex Owner id.
     * @returns {Record<string, any>}
     */
    static #row(text, value, ownerIndex) {
        const { hAlign, vAlign } = text
        return {
            id: text.id,
            x: text.x,
            y: text.y,
            text: value,
            value,
            color: DEFAULT_INK_COLOR,
            ...(text.color ? { strokeColor: text.color } : {}),
            recordType: 'text',
            sourceType: 'symbol_text',
            fontSize: text.fontSize,
            font: { ...text.font, hAlign, vAlign },
            ...(text.thickness ? { thickness: text.thickness } : {}),
            ...(text.italic ? { italic: true } : {}),
            rotation: text.rotation,
            anchor: TEXT_ANCHORS[hAlign],
            vAlign,
            ownerIndex
        }
    }
}

Object.freeze(KicadSchematicSymbolTextBuilder.prototype)
Object.freeze(KicadSchematicSymbolTextBuilder)
