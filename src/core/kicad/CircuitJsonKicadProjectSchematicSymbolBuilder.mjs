// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { CircuitJsonKicadProjectPinNumbers as PinNumbers } from './CircuitJsonKicadProjectPinNumbers.mjs'
import { CircuitJsonKicadProjectSchematicFields as Fields } from './CircuitJsonKicadProjectSchematicFields.mjs'
import { CircuitJsonKicadProjectSchematicPins as Pins } from './CircuitJsonKicadProjectSchematicPins.mjs'
import { CircuitJsonKicadProjectSchematicShapes as Shapes } from './CircuitJsonKicadProjectSchematicShapes.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const PIN_LENGTH = 2.54
const PIN_PITCH = 2.54
const HALF_WIDTH = 5.08
const SMALLEST_HALF_HEIGHT = 2.54
const SMALLEST_HALF_SIDE = 1.27
// Texts, pins, and boxes that no row describes have the sizes of KiCad.
const BOX_STYLE = [
    ['stroke', ['width', 0.15], ['type', 'default']],
    ['fill', ['type', 'background']]
]

/**
 * Builds the KiCad symbols of schematic parts.
 */
export class CircuitJsonKicadProjectSchematicSymbolBuilder {
    /**
     * Builds the library symbols of all parts. Parts whose symbols have the
     * same name and look alike share one, and any other gets a name of its own.
     * @param {object} context Export context.
     * @param {object[]} parts Parts of the schematic.
     * @param {(row: object) => string} nameOf Returns the name of a symbol.
     * @returns {{ nodes: Array[], names: Map<object, string> }} Symbols, and their names by part.
     */
    static library(context, parts, nameOf) {
        const nodes = []
        const names = new Map()
        const bodies = new Map()
        for (const part of parts) {
            const base = nameOf(part.row)
            const body = JSON.stringify(
                CircuitJsonKicadProjectSchematicSymbolBuilder.#drawingNodes(
                    context,
                    part,
                    base
                )
            )
            let name = base
            let number = 1
            while (bodies.has(name) && bodies.get(name) !== body) {
                name = base + '_' + number
                number += 1
            }
            names.set(part, name)
            if (bodies.has(name)) continue
            bodies.set(name, body)
            nodes.push(
                CircuitJsonKicadProjectSchematicSymbolBuilder.node(
                    context,
                    part,
                    name
                )
            )
        }
        return { nodes, names }
    }

    /**
     * Builds the library symbol of one part. The units of a part have bodies
     * of their own.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {string} name Name of the symbol.
     * @returns {Array}
     */
    static node(context, part, name) {
        const { row, units } = part
        return [
            'symbol',
            name,
            ...Metadata.symbolPropertyNodes(
                Fields.inSymbol(
                    context,
                    part,
                    CircuitJsonKicadProjectSchematicSymbolBuilder.edges(
                        context,
                        part,
                        units[0]
                    )
                ),
                {}
            ),
            ...Metadata.symbolFlagNodes(row),
            ...CircuitJsonKicadProjectSchematicSymbolBuilder.#drawingNodes(
                context,
                part,
                name
            )
        ]
    }

    /**
     * Builds everything of a library symbol but its properties.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {string} name Name of the symbol.
     * @returns {Array[]}
     */
    static #drawingNodes(context, part, name) {
        return [
            ...Metadata.symbolDisplayNodes(
                part.row,
                Pins.hiddenTexts(part.units.flatMap(({ pins }) => pins))
            ),
            ...CircuitJsonKicadProjectSchematicSymbolBuilder.#bodyNodes(
                context,
                part,
                // The units do not carry the name of a library.
                name.split(':').at(-1)
            )
        ]
    }

    /**
     * Lists the pins of a unit with their places around its origin.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @returns {{ pin: object, point: { x: number, y: number } }[]}
     */
    static pins(context, part, unit) {
        if (part.isStandIn) {
            return CircuitJsonKicadProjectSchematicSymbolBuilder.#standInPins(
                context,
                part
            )
        }
        const transform = SchematicTransform.forContext(context)
        return unit.pins.map((pin) => ({
            pin,
            point: transform.localPoint(unit.origin, pin.point)
        }))
    }

    /**
     * Returns the upper and the lower edge of a unit, where `y` counts up.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @returns {{ top: number, bottom: number }}
     */
    static edges(context, part, unit) {
        const transform = SchematicTransform.forContext(context)
        const { bounds } = unit
        const heights = [
            ...CircuitJsonKicadProjectSchematicSymbolBuilder.pins(
                context,
                part,
                unit
            ).map(({ point }) => point.y),
            ...(bounds && !part.isStandIn
                ? [bounds.minY, bounds.maxY].map(
                      (y) =>
                          transform.localPoint(unit.origin, {
                              x: bounds.minX,
                              y
                          }).y
                  )
                : [-SMALLEST_HALF_HEIGHT, SMALLEST_HALF_HEIGHT])
        ]
        return { top: Math.max(...heights), bottom: Math.min(...heights) }
    }

    /**
     * Returns a function that finds the symbol of a component. The component
     * names it, or a shape does that belongs to both.
     * @param {object[]} elements CircuitJSON elements.
     * @returns {(schematicComponent: object | null) => object | null}
     */
    static symbolFinder(elements) {
        const symbols = new Map()
        const linkedIds = new Map()
        const add = (map, key, value) => {
            if (key && value && !map.has(key)) map.set(key, value)
        }
        for (const element of elements) {
            const symbolId = Utils.text(element?.schematic_symbol_id)
            if (element?.type === 'schematic_symbol') {
                add(symbols, symbolId, element)
            } else if (Shapes.isShape(element)) {
                add(
                    linkedIds,
                    Utils.text(element.schematic_component_id),
                    symbolId
                )
            }
        }
        return (schematicComponent) =>
            symbols.get(
                Utils.text(schematicComponent?.schematic_symbol_id) ||
                    linkedIds.get(
                        Utils.text(schematicComponent?.schematic_component_id)
                    )
            ) || null
    }

    /**
     * Builds the bodies of all units. KiCad counts the units of a symbol up to
     * the highest number, so a lettered part has at least two of them.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {string} name Name of the symbol.
     * @returns {Array[]}
     */
    static #bodyNodes(context, part, name) {
        const bodies = new Map(
            part.units.map((unit) => [
                unit.number,
                CircuitJsonKicadProjectSchematicSymbolBuilder.#unitNodes(
                    context,
                    part,
                    unit
                )
            ])
        )
        if (bodies.size === 1 && !part.hasLetters) {
            return [...bodies.values()][0]
        }
        const count = Math.max(2, ...bodies.keys())
        return Array.from({ length: count }, (_, index) => [
            'symbol',
            name + '_' + (index + 1) + '_1',
            ...(bodies.get(index + 1) || [])
        ])
    }

    /**
     * Builds the shapes, texts, and pins of one unit.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @returns {Array[]}
     */
    static #unitNodes(context, part, unit) {
        const place = Shapes.inSymbol(
            SchematicTransform.forContext(context),
            unit.origin
        )
        const pins = CircuitJsonKicadProjectSchematicSymbolBuilder.pins(
            context,
            part,
            unit
        )
        const shapes = unit.shapes
            .map((shape) => Shapes.node(shape, place))
            .filter(Boolean)
        const needsBox = part.isStandIn || !unit.isDrawn
        return [
            ...(needsBox
                ? [
                      CircuitJsonKicadProjectSchematicSymbolBuilder.#boxNode(
                          part,
                          unit,
                          pins,
                          place
                      )
                  ]
                : []),
            ...shapes,
            ...unit.texts
                .map((text) => Shapes.text(text, place))
                .filter(Boolean),
            ...pins.map(({ pin, point }) => Pins.node(pin, point))
        ]
    }

    /**
     * Builds the box of a unit whose rows leave it to the reader.
     * @param {object} part Part of the schematic.
     * @param {object} unit Unit of the part.
     * @param {{ pin: object, point: { x: number, y: number } }[]} pins Pins around the origin.
     * @param {object} place Place of the shapes.
     * @returns {Array}
     */
    static #boxNode(part, unit, pins, place) {
        if (!part.isStandIn && unit.size) {
            return Shapes.node(
                {
                    type: 'schematic_rect',
                    center:
                        Utils.point(unit.symbol) ||
                        Utils.point(unit.component) ||
                        unit.origin,
                    ...unit.size,
                    is_filled: true
                },
                place
            )
        }

        const isDrawnByPins = !part.isStandIn && !unit.symbol
        const corners = isDrawnByPins
            ? pins.map(({ pin, point }) => Pins.innerEnd(pin, point))
            : [
                  { x: -HALF_WIDTH, y: -SMALLEST_HALF_HEIGHT },
                  { x: HALF_WIDTH, y: SMALLEST_HALF_HEIGHT },
                  ...pins.flatMap(({ point }) => [
                      { x: 0, y: point.y - PIN_PITCH / 2 },
                      { x: 0, y: point.y + PIN_PITCH / 2 }
                  ])
              ]
        const [left, right] =
            CircuitJsonKicadProjectSchematicSymbolBuilder.#range(
                corners.map(({ x }) => x)
            )
        const [bottom, top] =
            CircuitJsonKicadProjectSchematicSymbolBuilder.#range(
                corners.map(({ y }) => y)
            )
        return [
            'rectangle',
            ['start', left, bottom],
            ['end', right, top],
            ...BOX_STYLE
        ]
    }

    /**
     * Returns the range that some values span. A box needs a width and a
     * height, also where all pins stand in one line.
     * @param {number[]} values Coordinates.
     * @returns {[number, number]}
     */
    static #range(values) {
        const least = Math.min(...values)
        const most = Math.max(...values)
        return most - least < 2 * SMALLEST_HALF_SIDE
            ? [
                  Utils.round((least + most) / 2 - SMALLEST_HALF_SIDE),
                  Utils.round((least + most) / 2 + SMALLEST_HALF_SIDE)
              ]
            : [Utils.round(least), Utils.round(most)]
    }

    /**
     * Lists the pins of a part whose pins have no place in the source. They
     * stand on the left side of its box, the first one at the top. A pin that
     * states to have no number stands for a pad that no symbol can reach.
     * @param {object} context Export context.
     * @param {object} part Part of the schematic.
     * @returns {{ pin: object, point: { x: number, y: number } }[]}
     */
    static #standInPins(context, part) {
        const pins = PinNumbers.standIn(
            context,
            context.sourcePorts.byComponentId.get(part.row.sourceId) || []
        )
        return pins.map(({ port, number }, index) => ({
            pin: {
                sourcePortId: Utils.text(port.source_port_id),
                direction: 'left',
                length: PIN_LENGTH,
                number,
                name: Utils.text(port.name, index + 1),
                type: 'passive',
                shape: 'line',
                isHidden: false
            },
            point: {
                x: -HALF_WIDTH - PIN_LENGTH,
                y: Utils.round(((pins.length - 1) / 2 - index) * PIN_PITCH)
            }
        }))
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicSymbolBuilder.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicSymbolBuilder)
