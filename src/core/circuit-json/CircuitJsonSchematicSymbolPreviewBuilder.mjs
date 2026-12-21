// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolUnits } from '../kicad/KicadSymbolUnits.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicSymbolPreviewLayout } from './CircuitJsonSchematicSymbolPreviewLayout.mjs'
import { CircuitJsonSchematicSymbolPreviewPins } from './CircuitJsonSchematicSymbolPreviewPins.mjs'
import { CircuitJsonSchematicSymbolPreviewShapes } from './CircuitJsonSchematicSymbolPreviewShapes.mjs'
import { CircuitJsonSchematicSymbolPreviewTexts } from './CircuitJsonSchematicSymbolPreviewTexts.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const Layout = CircuitJsonSchematicSymbolPreviewLayout
const Pins = CircuitJsonSchematicSymbolPreviewPins
const Shapes = CircuitJsonSchematicSymbolPreviewShapes
const Texts = CircuitJsonSchematicSymbolPreviewTexts

/**
 * Builds schematic preview elements for standalone symbol-library entries. The
 * units of a symbol are schematic components of their own, as on a sheet, and
 * share the source component of the symbol.
 */
export class CircuitJsonSchematicSymbolPreviewBuilder {
    /**
     * Arranges the units of one symbol side by side, each in its first body
     * style.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @returns {{ units: { unit: number, letters: string, drawing: Record<string, any>, offset: { x: number, y: number } }[], extent: { minX: number, maxX: number, minY: number, maxY: number } }} Units at their places and the area that all of them occupy.
     */
    static arrange(symbol) {
        const numbers = KicadSymbolUnits.numbers(symbol)
        const units = numbers.map((unit) => ({
            unit,
            letters: numbers.length > 1 ? KicadSymbolUnits.letters(unit) : '',
            drawing: KicadSymbolUnits.drawing(symbol, unit)
        }))
        const boxes = units.map(({ drawing, letters }) =>
            CircuitJsonSchematicSymbolPreviewBuilder.#extent(drawing, letters)
        )
        const offsets = Layout.unitOffsets(boxes)
        return {
            units: units.map((entry, index) => ({
                ...entry,
                offset: offsets[index]
            })),
            extent: Layout.around(boxes, offsets)
        }
    }

    /**
     * Returns the preview elements of one symbol-library entry around its
     * origin.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} symbol Parsed symbol-library entry.
     * @param {number} symbolIndex Symbol index.
     * @param {{ unit: number, letters: string, drawing: Record<string, any>, offset: { x: number, y: number } }[]} units Arranged units of the symbol.
     * @param {string} sourceComponentId Source component id.
     * @param {Map<string, string>} sourcePortIds Source port ids by pin number.
     * @returns {object[]}
     */
    static rows(
        idScope,
        symbol,
        symbolIndex,
        units,
        sourceComponentId,
        sourcePortIds
    ) {
        const name = symbol.name || symbol.itemName || symbolIndex
        const schematicSymbolId = Primitives.id(idScope, [
            'schematic_symbol',
            name
        ])
        const usedIds = new Set()

        return [
            {
                type: 'schematic_symbol',
                schematic_symbol_id: schematicSymbolId,
                name: Primitives.string(
                    symbol.name || symbol.itemName,
                    'SYMBOL'
                )
            },
            ...units.flatMap(({ unit, letters, drawing, offset }) => {
                const isLater = unit !== units[0].unit
                const owner = {
                    schematic_component_id: Primitives.id(idScope, [
                        'schematic_component',
                        'library_symbol',
                        name,
                        ...(isLater ? ['unit', unit] : [])
                    ]),
                    schematic_symbol_id: schematicSymbolId
                }
                const rows = [
                    CircuitJsonSchematicSymbolPreviewBuilder.#component(
                        drawing,
                        owner,
                        sourceComponentId
                    ),
                    ...CircuitJsonSchematicSymbolPreviewBuilder.#drawingRows(
                        idScope,
                        drawing,
                        letters,
                        owner,
                        sourcePortIds
                    )
                ]
                CircuitJsonSchematicSymbolPreviewBuilder.#claimIds(
                    rows,
                    usedIds,
                    unit
                )
                return rows.map((row) => Layout.move(row, offset))
            })
        ]
    }

    /**
     * Returns the component that stands for one unit.
     * @param {Record<string, any>} drawing Drawing of the unit.
     * @param {{ schematic_component_id: string, schematic_symbol_id: string }} owner Ids of the component and its symbol.
     * @param {string} sourceComponentId Source component id.
     * @returns {object}
     */
    static #component(drawing, owner, sourceComponentId) {
        const { center, width, height } =
            CircuitJsonSchematicSymbolPreviewBuilder.#bounds(
                CircuitJsonSchematicSymbolPreviewBuilder.#points(drawing)
            )
        return {
            type: 'schematic_component',
            schematic_component_id: owner.schematic_component_id,
            source_component_id: sourceComponentId,
            schematic_symbol_id: owner.schematic_symbol_id,
            center,
            size: { width, height },
            symbol_display_value: Primitives.string(
                drawing.properties?.Value || drawing.itemName || drawing.name,
                ''
            )
        }
    }

    /**
     * Returns the pins, shapes, and texts of one unit. Marks of pins lie on the
     * body, so they follow the shapes.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} drawing Drawing of the unit.
     * @param {string} letters Letters of the unit behind the reference.
     * @param {{ schematic_component_id: string, schematic_symbol_id: string }} owner Ids of the component and its symbol.
     * @param {Map<string, string>} sourcePortIds Source port ids by pin number.
     * @returns {object[]}
     */
    static #drawingRows(idScope, drawing, letters, owner, sourcePortIds) {
        const shapePoints = Shapes.points(drawing)
        const body = CircuitJsonSchematicSymbolPreviewBuilder.#bounds(
            shapePoints.length
                ? shapePoints
                : CircuitJsonSchematicSymbolPreviewBuilder.#points(drawing)
        )
        return [
            ...Pins.rows(idScope, drawing, owner, sourcePortIds, body),
            ...Shapes.rows(idScope, drawing, owner),
            ...Pins.markRows(idScope, drawing, owner, sourcePortIds),
            ...Texts.rows(idScope, drawing, letters, owner)
        ]
    }

    /**
     * Gives the rows of one unit ids of their own. A later unit repeats what
     * all units show, and rows that repeat an earlier unit add their unit.
     * @param {Record<string, any>[]} rows Rows of the unit.
     * @param {Set<string>} usedIds Ids of the earlier units.
     * @param {number} unit Number of the unit.
     * @returns {void}
     */
    static #claimIds(rows, usedIds, unit) {
        for (const row of rows) {
            const field = row.type + '_id'
            if (usedIds.has(row[field])) row[field] += '_unit_' + unit
        }
        for (const row of rows) usedIds.add(row[row.type + '_id'])
    }

    /**
     * Returns the area one unit occupies with its pins and visible texts.
     * @param {Record<string, any>} drawing Drawing of the unit.
     * @param {string} letters Letters of the unit behind the reference.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static #extent(drawing, letters) {
        return CircuitJsonSchematicSymbolPreviewBuilder.#bounds([
            ...Pins.points(drawing),
            ...Shapes.points(drawing),
            ...Texts.corners(drawing, letters)
        ])
    }

    /**
     * Returns the points of the pins and shapes of one unit. The texts of the
     * drawing stand in for a unit that shows nothing else.
     * @param {Record<string, any>} drawing Drawing of the unit.
     * @returns {{ x: number, y: number }[]}
     */
    static #points(drawing) {
        const points = [...Pins.points(drawing), ...Shapes.points(drawing)]
        return points.length
            ? points
            : Texts.corners({ ...drawing, propertyRows: [] }, '')
    }

    /**
     * Returns a bounds descriptor for sampled points.
     * @param {{ x: number, y: number }[]} points Sampled points.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number, center: { x: number, y: number }, width: number, height: number }}
     */
    static #bounds(points) {
        let [minX, maxX, minY, maxY] = points.length
            ? [Infinity, -Infinity, Infinity, -Infinity]
            : [0, 0, 0, 0]
        for (const { x, y } of points) {
            minX = Math.min(minX, x)
            maxX = Math.max(maxX, x)
            minY = Math.min(minY, y)
            maxY = Math.max(maxY, y)
        }

        return {
            minX,
            maxX,
            minY,
            maxY,
            center: {
                x: Primitives.round((minX + maxX) / 2),
                y: Primitives.round((minY + maxY) / 2)
            },
            width: Primitives.round(Math.max(1, maxX - minX)),
            height: Primitives.round(Math.max(1, maxY - minY))
        }
    }
}

Object.freeze(CircuitJsonSchematicSymbolPreviewBuilder.prototype)
Object.freeze(CircuitJsonSchematicSymbolPreviewBuilder)
