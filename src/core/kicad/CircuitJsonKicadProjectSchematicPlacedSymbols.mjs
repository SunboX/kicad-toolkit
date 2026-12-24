// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { CircuitJsonKicadProjectSchematicFields as Fields } from './CircuitJsonKicadProjectSchematicFields.mjs'
import { CircuitJsonKicadProjectSchematicInstances as Instances } from './CircuitJsonKicadProjectSchematicInstances.mjs'
import { CircuitJsonKicadProjectSchematicPins as Pins } from './CircuitJsonKicadProjectSchematicPins.mjs'
import { CircuitJsonKicadProjectSchematicSymbolBuilder as SymbolBuilder } from './CircuitJsonKicadProjectSchematicSymbolBuilder.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Places the symbols of the parts on a KiCad sheet.
 */
export class CircuitJsonKicadProjectSchematicPlacedSymbols {
    /**
     * Builds one placed symbol for every unit of every part.
     * @param {object} context Export context.
     * @param {object[]} parts Parts of the schematic.
     * @param {Map<object, string>} names Names of their symbols in the sheet.
     * @returns {Array[]}
     */
    static nodes(context, parts, names) {
        const transform = SchematicTransform.forContext(context)
        return CircuitJsonKicadProjectSchematicPlacedSymbols.#placements(
            parts
        ).map(({ part, unit, uuid }) => {
            const { row, reference } = part
            const name = names.get(part)
            const libId = Metadata.symbolLibId(context, {
                ...row,
                symbolName: name
            })
            const place = transform.pagePoint(unit.place)
            return [
                'symbol',
                ['lib_id', libId],
                // The sheet embeds the symbol without the name of its library.
                ...(name === libId ? [] : [['lib_name', name]]),
                ['at', place.x, place.y, unit.rotation],
                ['unit', unit.number],
                ...Metadata.placedSymbolFlagNodes(unit.row),
                ['uuid', uuid],
                ...Fields.onSheet(
                    context,
                    part,
                    unit,
                    SymbolBuilder.edges(context, part, unit)
                ),
                Instances.node(context, reference, unit.number)
            ]
        })
    }

    /**
     * Builds the list of symbol references that older KiCad versions read.
     * @param {object} context Export context.
     * @param {object[]} parts Parts of the schematic.
     * @returns {Array[]}
     */
    static instanceListNodes(context, parts) {
        const placements =
            CircuitJsonKicadProjectSchematicPlacedSymbols.#placements(parts)
        if (!placements.length) return []
        return [
            [
                'symbol_instances',
                ...placements.map(({ part, unit, uuid }) => [
                    'path',
                    '/' + uuid,
                    ['reference', part.reference],
                    ['unit', unit.number],
                    ['value', unit.value],
                    ['footprint', Fields.footprint(context, part, unit)]
                ])
            ]
        ]
    }

    /**
     * Lists the pins of all placed symbols in page coordinates.
     * @param {object} context Export context.
     * @param {object[]} parts Parts of the schematic.
     * @returns {{ sourcePortId: string, point: { x: number, y: number }, direction: string, isStandIn: boolean }[]}
     */
    static pins(context, parts) {
        const transform = SchematicTransform.forContext(context)
        return parts.flatMap((part) =>
            part.units.flatMap((unit) =>
                SymbolBuilder.pins(context, part, unit).map(
                    ({ pin, point }) => ({
                        sourcePortId: pin.sourcePortId,
                        point: transform.placedPoint(
                            unit.place,
                            unit.rotation,
                            point
                        ),
                        direction: Pins.turned(pin.direction, unit.rotation),
                        isStandIn: part.isStandIn
                    })
                )
            )
        )
    }

    /**
     * Lists the placed units with their unique ids.
     * @param {object[]} parts Parts of the schematic.
     * @returns {{ part: object, unit: object, uuid: string }[]}
     */
    static #placements(parts) {
        const counts = new Map()
        return parts.flatMap((part) =>
            part.units.map((unit) => {
                const { sourceId } = part.row
                const count = counts.get(sourceId) || 0
                counts.set(sourceId, count + 1)
                return {
                    part,
                    unit,
                    uuid: Utils.uuid(
                        'sch:' + sourceId + (count ? ':' + count : '')
                    )
                }
            })
        )
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicPlacedSymbols.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicPlacedSymbols)
