// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { CircuitJsonKicadProjectSchematicColor as Color } from './CircuitJsonKicadProjectSchematicColor.mjs'
import { CircuitJsonKicadProjectSchematicTextStyle as TextStyle } from './CircuitJsonKicadProjectSchematicTextStyle.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const DISTANCE = 2.54

// Every part has these fields. A reader of the sheet sees the first two.
const OWN_FIELDS = ['reference', 'value', 'footprint']
const SHOWN_FIELDS = ['reference', 'value']
// What a property of the metadata tells beside its name and its value.
const FIELD_LOOK = ['at', 'font', 'justify', 'hidden']

/**
 * Writes the reference, the value, and the other fields of a part. A text of
 * the drawing that shows one of them gives the field its place and its font.
 */
export class CircuitJsonKicadProjectSchematicFields {
    /**
     * Describes the fields of a library symbol around its origin.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {{ top: number, bottom: number }} edges Upper and lower edge of the symbol, where `y` counts up.
     * @returns {object[]} Property rows.
     */
    static inSymbol(context, part, edges) {
        return CircuitJsonKicadProjectSchematicFields.#rows(
            context,
            part,
            part.units[0],
            part.row.reference,
            edges
        )
    }

    /**
     * Builds the fields of a placed unit. KiCad stores their places on the
     * sheet, but still turns their reading direction with the symbol.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @param {{ top: number, bottom: number }} edges Upper and lower edge of the unit, where `y` counts up.
     * @returns {Array[]} Property nodes.
     */
    static onSheet(context, part, unit, edges) {
        const transform = SchematicTransform.forContext(context)
        const isTurned = Math.abs(Utils.number(unit.rotation, 0)) % 180 === 90
        const center = transform.pagePoint(unit.place)
        return Metadata.symbolPropertyNodes(
            CircuitJsonKicadProjectSchematicFields.#rows(
                context,
                part,
                unit,
                part.reference,
                edges
            ).map(({ at: [x, y, angle], isInDrawing, ...field }) => {
                const point = isInDrawing
                    ? transform.placedPoint(unit.place, unit.rotation, { x, y })
                    : { x: center.x + x, y: Utils.round(center.y - y) }
                return {
                    ...field,
                    at: [point.x, point.y, isTurned ? 90 - angle : angle]
                }
            }),
            {}
        )
    }

    /**
     * Returns the footprint of a unit, as its symbol states it or as the
     * exported library names it.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @returns {string}
     */
    static footprint(context, part, unit) {
        const stated = CircuitJsonKicadProjectSchematicFields.#stated(
            part,
            unit
        ).find(({ name }) => name.toLowerCase() === 'footprint')
        return stated?.value ?? Metadata.footprintLibId(context, part.row)
    }

    /**
     * Lists the fields that belong to a unit. KiCad stores a set of its own for
     * every unit. A unit that states none has those of the part.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @returns {object[]} Property rows.
     */
    static #stated(part, unit) {
        const own = Metadata.symbolProperties(unit.row)
        return own.length ? own : Metadata.symbolProperties(part.row)
    }

    /**
     * Describes the fields of a unit around its origin, where `y` counts up.
     * The metadata of a symbol may state further ones and how a field looks.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @param {string} reference Reference to write.
     * @param {{ top: number, bottom: number }} edges Upper and lower edge of the unit.
     * @returns {object[]}
     */
    static #rows(context, part, unit, reference, { top, bottom }) {
        const stated = new Map(
            CircuitJsonKicadProjectSchematicFields.#stated(part, unit).map(
                (property) => [property.name.toLowerCase(), property]
            )
        )
        const fields = new Map([
            ['reference', { name: 'Reference', value: reference }],
            ['value', { name: 'Value', value: unit.value }],
            [
                'footprint',
                {
                    name: 'Footprint',
                    value: CircuitJsonKicadProjectSchematicFields.footprint(
                        context,
                        part,
                        unit
                    )
                }
            ],
            ...[...stated].filter(([key]) => !OWN_FIELDS.includes(key))
        ])
        const looks = new Map(
            Metadata.symbolProperties(unit.row).map((property) => [
                property.name.toLowerCase(),
                property
            ])
        )
        const isShown = CircuitJsonKicadProjectSchematicFields.#isShown(
            part,
            unit
        )
        return [...fields].map(([key, { name, value }], index) => ({
            name,
            value,
            // The reference stands above the drawing, all others below it.
            at: [
                0,
                Utils.round(index ? bottom - index * DISTANCE : top + DISTANCE),
                0
            ],
            hidden: !(SHOWN_FIELDS.includes(key) && isShown),
            ...CircuitJsonKicadProjectSchematicFields.#look(looks.get(key)),
            ...CircuitJsonKicadProjectSchematicFields.#drawnLook(
                context,
                unit,
                unit.fieldTexts.get(key)
            )
        }))
    }

    /**
     * Returns the look of a field that the metadata of the symbol states.
     * @param {object | undefined} property Property of the metadata.
     * @returns {object}
     */
    static #look(property) {
        const { at, font, ...look } = Object.fromEntries(
            Object.entries(property || {}).filter(
                ([key, value]) =>
                    FIELD_LOOK.includes(key) && value !== undefined
            )
        )
        return {
            ...look,
            ...(font
                ? {
                      font: Array.isArray(font.color)
                          ? font
                          : { ...font, color: Color.node(font.color) }
                  }
                : {}),
            ...(at
                ? {
                      at: Array.isArray(at)
                          ? at
                          : [at.x ?? 0, at.y ?? 0, at.rotation ?? 0],
                      isInDrawing: true
                  }
                : {})
        }
    }

    /**
     * Returns the look of a field that a text of the drawing shows.
     * @param {object} context Export context.
     * @param {object} unit Unit of the part.
     * @param {object | undefined} text Text row that shows the value.
     * @returns {object}
     */
    static #drawnLook(context, unit, text) {
        const point = Utils.point(
            text?.anchor_position || text?.position || text
        )
        if (!point) return {}
        const transform = SchematicTransform.forContext(context)
        const local = transform.localPoint(unit.origin, point)
        const { isUpwards, sides } = TextStyle.placement(text)
        return {
            at: [local.x, local.y, isUpwards ? 90 : 0],
            font: TextStyle.font(text, (length) => transform.length(length)),
            justify: sides,
            hidden: false,
            isInDrawing: true
        }
    }

    /**
     * Tells whether a field without a text of its own is visible. A drawing
     * that writes other texts leaves it out on purpose.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @returns {boolean}
     */
    static #isShown(part, unit) {
        if (part.isStandIn || unit.isLabelled) return true
        return Boolean(
            unit.symbol && !unit.texts.length && !unit.fieldTexts.size
        )
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicFields.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicFields)
