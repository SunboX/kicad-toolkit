// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolTextPlacement } from '../kicad/KicadSymbolTextPlacement.mjs'
import { KicadSymbolTextVariables } from '../kicad/KicadSymbolTextVariables.mjs'
import { KicadTextFont } from '../kicad/KicadTextFont.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicSymbolPreviewLayout } from './CircuitJsonSchematicSymbolPreviewLayout.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const Layout = CircuitJsonSchematicSymbolPreviewLayout
const FONT_SIZE = 1.27
const CHARACTER_WIDTH = 0.65
// Distance of two lines of a text compared with the height of its glyphs.
const LINE_PITCH = 1.61
const REFERENCE = 'Reference'

/**
 * Writes the texts of one unit of a library symbol: its visible fields and the
 * texts that belong to its drawing.
 */
export class CircuitJsonSchematicSymbolPreviewTexts {
    /**
     * Returns one row per text. The renderers of CircuitJSON draw a row as a
     * single line, so every line of a longer text has a row of its own.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {string} letters Letters of the unit behind the reference.
     * @param {{ schematic_component_id: string, schematic_symbol_id: string }} owner Component and symbol the rows belong to.
     * @returns {object[]}
     */
    static rows(idScope, symbol, letters, owner) {
        return CircuitJsonSchematicSymbolPreviewTexts.#texts(
            symbol,
            letters
        ).map((text) => ({
            type: 'schematic_text',
            schematic_text_id: Primitives.id(idScope, [
                'schematic_text',
                text.family,
                owner.schematic_symbol_id,
                ...text.order
            ]),
            ...owner,
            text: text.value,
            position: text.position,
            rotation: text.rotation,
            anchor: CircuitJsonSchematicSymbolPreviewTexts.#anchor(text),
            font_size: text.fontSize,
            ...KicadTextFont.sheetRow(text),
            ...(text.color ? { color: text.color } : {}),
            ...(text.fieldName ? { source_text_kind: text.fieldName } : {})
        }))
    }

    /**
     * Returns the corners of the areas that all texts occupy.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {string} letters Letters of the unit behind the reference.
     * @returns {{ x: number, y: number }[]}
     */
    static corners(symbol, letters) {
        return CircuitJsonSchematicSymbolPreviewTexts.#texts(
            symbol,
            letters
        ).flatMap(CircuitJsonSchematicSymbolPreviewTexts.#textCorners)
    }

    /**
     * Lists all visible texts at their places on the sheet.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {string} letters Letters of the unit behind the reference.
     * @returns {{ family: string, order: number[], value: string, position: { x: number, y: number }, rotation: number, hAlign: string, vAlign: string, fontSize: number, color?: string, fieldName?: string }[]}
     */
    static #texts(symbol, letters) {
        const variables = KicadSymbolTextVariables.of(
            Object.entries(symbol.properties || {})
        )
        const lines = (family, text, place) =>
            CircuitJsonSchematicSymbolPreviewTexts.#lines(
                family,
                text,
                KicadSymbolTextVariables.expand(text.value, variables),
                place
            )
        return [
            ...CircuitJsonSchematicSymbolPreviewTexts.#fields(symbol, letters),
            ...Primitives.array(symbol.texts)
                .filter((text) => !text.hidden)
                .flatMap((text) =>
                    lines('symbol_text', text, {
                        ...Layout.point(text.at),
                        rotation: text.at.rotation
                    })
                ),
            ...Primitives.array(symbol.textBoxes)
                .filter((box) => !box.hidden)
                .flatMap((box) =>
                    lines(
                        'symbol_text_box',
                        box,
                        KicadSymbolTextPlacement.inBox(
                            box,
                            CircuitJsonSchematicSymbolPreviewTexts.#frame(box)
                        )
                    )
                )
        ]
    }

    /**
     * Lists the visible fields. KiCad puts the letters of a unit behind the
     * reference.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {string} letters Letters of the unit behind the reference.
     * @returns {object[]}
     */
    static #fields(symbol, letters) {
        return [...Primitives.array(symbol.propertyRows).entries()]
            .filter(([, field]) => !field.hidden && field.value)
            .map(([index, field]) => ({
                family: 'symbol_property',
                order: [index],
                fieldName: field.name,
                value:
                    Primitives.string(field.value, '') +
                    (field.name === REFERENCE ? letters : ''),
                position: Layout.point(field.at),
                rotation: Layout.rotation(field.at?.rotation),
                hAlign: field.hAlign || 'center',
                vAlign: field.vAlign || 'center',
                fontSize: Primitives.number(field.fontSize, FONT_SIZE),
                font: field.font,
                color: field.color
            }))
    }

    /**
     * Splits a text of the drawing into its lines. They stay together at the
     * anchor: below it, above it, or around it.
     * @param {string} family Kind of text in the ids of the rows.
     * @param {Record<string, any>} text Parsed text or text box.
     * @param {string} value Text without variables.
     * @param {{ x: number, y: number, rotation: number }} place Anchor on the sheet and direction in KiCad.
     * @returns {object[]}
     */
    static #lines(family, text, value, { x, y, rotation }) {
        const { index, fontSize, font, thickness, hAlign, vAlign, color } = text
        const lines = value
            .replace(/\r\n?/gu, '\n')
            .replace(/\n+$/u, '')
            .split('\n')
        const above =
            { top: 0, bottom: lines.length - 1 }[vAlign] ??
            (lines.length - 1) / 2

        return lines.flatMap((line, position) => {
            if (!line.trim()) return []
            const distance = (position - above) * fontSize * LINE_PITCH
            return [
                {
                    family,
                    order: lines.length > 1 ? [index, position + 1] : [index],
                    value: line,
                    position: rotation
                        ? Primitives.point(x + distance, y)
                        : Primitives.point(x, y + distance),
                    rotation: Layout.rotation(rotation),
                    hAlign,
                    vAlign,
                    fontSize,
                    font,
                    thickness,
                    color
                }
            ]
        })
    }

    /**
     * Returns the frame of a text box on the sheet.
     * @param {Record<string, any>} box Parsed text box.
     * @returns {{ x: number, y: number, width: number, height: number }}
     */
    static #frame(box) {
        const start = Layout.point(box.start)
        const end = Layout.point(box.end)
        return {
            x: Math.min(start.x, end.x),
            y: Math.min(start.y, end.y),
            width: Math.abs(end.x - start.x),
            height: Math.abs(end.y - start.y)
        }
    }

    /**
     * Returns the corners of the area one text occupies. Every vertical
     * alignment fits within it.
     * @param {Record<string, any>} text Text at its place on the sheet.
     * @returns {{ x: number, y: number }[]}
     */
    static #textCorners({ value, position, rotation, hAlign, fontSize }) {
        const length = value.length * fontSize * CHARACTER_WIDTH
        const start = { left: 0, right: -length }[hAlign] ?? -length / 2
        const angle = (rotation * Math.PI) / 180
        const cosine = Math.cos(angle)
        const sine = Math.sin(angle)
        return [start, start + length].flatMap((along) =>
            [-fontSize, fontSize].map((across) => ({
                x: position.x + along * cosine - across * sine,
                y: position.y + along * sine + across * cosine
            }))
        )
    }

    /**
     * Returns the CircuitJSON anchor of a text.
     * @param {{ hAlign: string, vAlign: string }} text Text at its place on the sheet.
     * @returns {string}
     */
    static #anchor({ hAlign, vAlign }) {
        return vAlign === 'center' && hAlign === 'center'
            ? 'center'
            : vAlign + '_' + hAlign
    }
}

Object.freeze(CircuitJsonSchematicSymbolPreviewTexts.prototype)
Object.freeze(CircuitJsonSchematicSymbolPreviewTexts)
