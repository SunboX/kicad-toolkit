// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectFont as Font } from './CircuitJsonKicadProjectFont.mjs'
import { CircuitJsonKicadProjectSchematicColor as Color } from './CircuitJsonKicadProjectSchematicColor.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const DEFAULT_SIZE = 1.27
const OPPOSITE_SIDES = Object.freeze({
    left: 'right',
    right: 'left',
    top: 'bottom',
    bottom: 'top'
})

/**
 * Tells how KiCad has to align a text so that it covers the same place as in
 * the rows. A row turns its text clockwise by any angle. KiCad reads texts to
 * the right or upwards only.
 */
export class CircuitJsonKicadProjectSchematicTextStyle {
    /**
     * Returns the reading direction and the sides a text is aligned to. A text
     * that would stand on its head or read downwards keeps its place and reads
     * the other way round.
     * @param {object} element Text row.
     * @returns {{ isUpwards: boolean, sides: string[] }}
     */
    static placement(element) {
        const quarters =
            ((Math.round(Utils.number(element.rotation, 0) / 90) % 4) + 4) % 4
        const sides = CircuitJsonKicadProjectSchematicTextStyle.#sides(
            element.anchor
        )
        const isTurnedRound = quarters === 1 || quarters === 2
        return {
            isUpwards: quarters % 2 === 1,
            sides: isTurnedRound
                ? sides.map((side) => OPPOSITE_SIDES[side])
                : sides
        }
    }

    /**
     * Describes the font of a text, whose size is the height and the width of
     * its letters.
     * @param {object} element Text row.
     * @param {(length: number) => number} toKicad Turns a length of the rows into millimeters.
     * @returns {{ size: number[], thickness: number, color: Array | null, face?: string, bold?: true, italic?: true, lineSpacing?: number }}
     */
    static font(element, toKicad) {
        const length = CircuitJsonKicadProjectSchematicTextStyle.#length
        const height = length(
            element.font_size || element.size,
            toKicad,
            DEFAULT_SIZE
        )
        return {
            size: [height, length(element.font_width, toKicad, height)],
            thickness: length(
                element.thickness || element.stroke_width,
                toKicad,
                0
            ),
            color: Color.node(element.color),
            ...Font.style(element)
        }
    }

    /**
     * Builds the effects of a text.
     * @param {object} element Text row.
     * @param {(length: number) => number} toKicad Turns a length of the rows into millimeters.
     * @param {string[]} [sides] Sides the text is aligned to.
     * @returns {Array}
     */
    static effectsNode(
        element,
        toKicad,
        sides = CircuitJsonKicadProjectSchematicTextStyle.placement(element)
            .sides
    ) {
        return [
            'effects',
            Font.node(
                CircuitJsonKicadProjectSchematicTextStyle.font(element, toKicad)
            ),
            ...(sides.length ? [['justify', ...sides]] : [])
        ]
    }

    /**
     * Reads the sides an anchor names, the horizontal one first. KiCad centers
     * a text that names none.
     * @param {unknown} anchor Anchor of a text row.
     * @returns {string[]}
     */
    static #sides(anchor) {
        const words = Utils.text(anchor).toLowerCase().split('_')
        return [
            ['left', 'right'],
            ['top', 'bottom']
        ].flatMap((sides) => sides.filter((side) => words.includes(side)))
    }

    /**
     * Resolves a stated length or its default in millimeters.
     * @param {unknown} value Stated length.
     * @param {(length: number) => number} toKicad Turns a length of the rows into millimeters.
     * @param {number} fallback Default in millimeters.
     * @returns {number}
     */
    static #length(value, toKicad, fallback) {
        const stated = Utils.number(value, NaN)
        return Number.isFinite(stated) ? toKicad(stated) : fallback
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicTextStyle.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicTextStyle)
