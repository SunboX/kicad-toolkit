// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicSymbolPreviewLayout } from './CircuitJsonSchematicSymbolPreviewLayout.mjs'
import { CircuitJsonSchematicSymbolPreviewShapes } from './CircuitJsonSchematicSymbolPreviewShapes.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const Layout = CircuitJsonSchematicSymbolPreviewLayout
const Shapes = CircuitJsonSchematicSymbolPreviewShapes
const PROPERTY_FONT_SIZE = 1.27
const CHARACTER_WIDTH = 0.65

/**
 * Builds schematic preview elements for standalone symbol-library entries.
 */
export class CircuitJsonSchematicSymbolPreviewBuilder {
    /**
     * Appends preview elements for one symbol-library entry.
     * @param {object[]} circuitJson Circuit JSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @param {number} symbolIndex Symbol index.
     * @param {string} sourceComponentId Source component id.
     * @param {Map<string, string>} sourcePortIdsByPinNumber Source port ids by pin number.
     * @param {{ x: number, y: number }} [offset] Place of the symbol on the preview sheet.
     * @returns {void}
     */
    static append(
        circuitJson,
        idScope,
        symbol,
        symbolIndex,
        sourceComponentId,
        sourcePortIdsByPinNumber,
        offset = { x: 0, y: 0 }
    ) {
        const rows = []
        const schematicSymbolId = Primitives.id(idScope, [
            'schematic_symbol',
            symbol.name || symbol.itemName || symbolIndex
        ])
        const schematicComponentId = Primitives.id(idScope, [
            'schematic_component',
            'library_symbol',
            symbol.name || symbol.itemName || symbolIndex
        ])
        const bounds = CircuitJsonSchematicSymbolPreviewBuilder.#bounds(symbol)
        const bodyBounds =
            CircuitJsonSchematicSymbolPreviewBuilder.#bodyBounds(symbol) ||
            bounds

        rows.push({
            type: 'schematic_symbol',
            schematic_symbol_id: schematicSymbolId,
            name: Primitives.string(symbol.name || symbol.itemName, 'SYMBOL')
        })
        rows.push({
            type: 'schematic_component',
            schematic_component_id: schematicComponentId,
            source_component_id: sourceComponentId,
            schematic_symbol_id: schematicSymbolId,
            center: bounds.center,
            size: {
                width: bounds.width,
                height: bounds.height
            },
            symbol_display_value: Primitives.string(
                symbol.properties?.Value || symbol.itemName || symbol.name,
                ''
            )
        })

        CircuitJsonSchematicSymbolPreviewBuilder.#appendPorts(
            rows,
            idScope,
            symbol,
            schematicComponentId,
            sourcePortIdsByPinNumber,
            bodyBounds
        )
        rows.push(
            ...Shapes.rows(idScope, symbol, {
                schematic_component_id: schematicComponentId,
                schematic_symbol_id: schematicSymbolId
            })
        )
        CircuitJsonSchematicSymbolPreviewBuilder.#appendProperties(
            rows,
            idScope,
            symbol,
            schematicComponentId,
            schematicSymbolId
        )
        for (const row of rows) circuitJson.push(Layout.move(row, offset))
    }

    /**
     * Returns the area one symbol occupies with its pins and visible texts.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static extent(symbol) {
        const points = [
            ...CircuitJsonSchematicSymbolPreviewBuilder.#points(symbol),
            ...Primitives.array(symbol.propertyRows)
                .filter((property) => !property.hidden && property.value)
                .flatMap((property) =>
                    CircuitJsonSchematicSymbolPreviewBuilder.#textCorners(
                        property
                    )
                )
        ]
        return CircuitJsonSchematicSymbolPreviewBuilder.#boundsFromPoints(
            points.length ? points : [{ x: 0, y: 0 }]
        )
    }

    /**
     * Returns the corners of the area one property text occupies. Every
     * vertical alignment fits within it.
     * @param {Record<string, any>} property Parsed symbol property.
     * @returns {{ x: number, y: number }[]}
     */
    static #textCorners(property) {
        const { x, y } = Layout.point(property.at)
        const height = Primitives.number(property.fontSize, PROPERTY_FONT_SIZE)
        const length = String(property.value).length * height * CHARACTER_WIDTH
        const start =
            { left: 0, right: -length }[property.hAlign] ?? -length / 2
        const angle = (Layout.rotation(property.at?.rotation) * Math.PI) / 180
        const cosine = Math.cos(angle)
        const sine = Math.sin(angle)
        return [start, start + length].flatMap((along) =>
            [-height, height].map((across) => ({
                x: x + along * cosine - across * sine,
                y: y + along * sine + across * cosine
            }))
        )
    }

    /**
     * Returns the CircuitJSON anchor of one property text.
     * @param {Record<string, any>} property Parsed symbol property.
     * @returns {string}
     */
    static #textAnchor(property) {
        const vertical = property.vAlign || 'center'
        const horizontal = property.hAlign || 'center'
        return vertical === 'center' && horizontal === 'center'
            ? 'center'
            : vertical + '_' + horizontal
    }

    /**
     * Returns the name of a pin. KiCad stores a tilde for pins without one.
     * @param {Record<string, unknown>} pin Parsed symbol pin.
     * @returns {string}
     */
    static pinName(pin) {
        const name = String(pin.name || '').trim()
        return name === '~' ? '' : name
    }

    /**
     * Returns the text KiCad shows at a pin: its name, or else its number.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @param {Record<string, unknown>} pin Parsed symbol pin.
     * @param {string} pinNumber Pin number.
     * @returns {string}
     */
    static #pinLabel(symbol, pin, pinNumber) {
        if (pin.hidden) return ''
        const name = symbol.pinNamesHidden
            ? ''
            : CircuitJsonSchematicSymbolPreviewBuilder.pinName(pin)
        return name || (symbol.pinNumbersHidden ? '' : pinNumber)
    }

    /**
     * Appends schematic ports and pin stub lines.
     * @param {object[]} circuitJson Circuit JSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @param {string} schematicComponentId Schematic component id.
     * @param {Map<string, string>} sourcePortIdsByPinNumber Source port ids by pin number.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bodyBounds Drawn symbol body bounds.
     * @returns {void}
     */
    static #appendPorts(
        circuitJson,
        idScope,
        symbol,
        schematicComponentId,
        sourcePortIdsByPinNumber,
        bodyBounds
    ) {
        for (const [pinIndex, pin] of Primitives.array(symbol.pins).entries()) {
            const pinNumber = String(pin.number || pinIndex + 1)
            const sourcePortId = sourcePortIdsByPinNumber.get(pinNumber)
            if (!sourcePortId) continue

            const outer = Layout.point(pin.at)
            const inner =
                CircuitJsonSchematicSymbolPreviewBuilder.#pinInnerPoint(pin)
            const placement =
                CircuitJsonSchematicSymbolPreviewBuilder.#portPlacement(
                    outer,
                    bodyBounds
                )

            circuitJson.push({
                type: 'schematic_port',
                schematic_port_id: Primitives.id(idScope, [
                    'schematic_port',
                    'library_symbol',
                    sourcePortId
                ]),
                schematic_component_id: schematicComponentId,
                source_port_id: sourcePortId,
                center: outer,
                facing_direction:
                    CircuitJsonSchematicSymbolPreviewBuilder.#facingDirection(
                        pin.orientation
                    ),
                side_of_component: placement.side,
                distance_from_component_edge: placement.distance,
                display_pin_label:
                    CircuitJsonSchematicSymbolPreviewBuilder.#pinLabel(
                        symbol,
                        pin,
                        pinNumber
                    )
            })
            if (pin.hidden) continue
            circuitJson.push({
                type: 'schematic_line',
                schematic_line_id: Primitives.id(idScope, [
                    'schematic_line',
                    'library_pin',
                    sourcePortId
                ]),
                schematic_component_id: schematicComponentId,
                x1: outer.x,
                y1: outer.y,
                x2: inner.x,
                y2: inner.y,
                stroke_width: 0.15,
                color: Shapes.ink,
                is_dashed: false
            })
        }
    }

    /**
     * Appends visible symbol property text rows.
     * @param {object[]} circuitJson Circuit JSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @param {string} schematicComponentId Schematic component id.
     * @param {string} schematicSymbolId Schematic symbol id.
     * @returns {void}
     */
    static #appendProperties(
        circuitJson,
        idScope,
        symbol,
        schematicComponentId,
        schematicSymbolId
    ) {
        for (const [propertyIndex, property] of Primitives.array(
            symbol.propertyRows
        ).entries()) {
            if (property.hidden || !property.value) continue
            circuitJson.push({
                type: 'schematic_text',
                schematic_text_id: Primitives.id(idScope, [
                    'schematic_text',
                    'symbol_property',
                    schematicSymbolId,
                    propertyIndex
                ]),
                schematic_component_id: schematicComponentId,
                schematic_symbol_id: schematicSymbolId,
                text: Primitives.string(property.value, ''),
                position: Layout.point(property.at),
                rotation: Layout.rotation(property.at?.rotation),
                anchor: CircuitJsonSchematicSymbolPreviewBuilder.#textAnchor(
                    property
                ),
                font_size: Primitives.number(
                    property.fontSize,
                    PROPERTY_FONT_SIZE
                )
            })
        }
    }

    /**
     * Returns a symbol preview bounds descriptor.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @returns {{ center: { x: number, y: number }, width: number, height: number }}
     */
    static #bounds(symbol) {
        const points = CircuitJsonSchematicSymbolPreviewBuilder.#points(symbol)
        if (points.length === 0) {
            return { center: { x: 0, y: 0 }, width: 1, height: 1 }
        }

        return CircuitJsonSchematicSymbolPreviewBuilder.#boundsFromPoints(
            points
        )
    }

    /**
     * Returns the pin ends and graphic points of one symbol.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @returns {{ x: number, y: number }[]}
     */
    static #points(symbol) {
        return [
            ...Primitives.array(symbol.pins).map((pin) => Layout.point(pin.at)),
            ...Shapes.points(symbol)
        ]
    }

    /**
     * Returns bounds around symbol graphics, excluding external pin endpoints.
     * @param {Record<string, unknown>} symbol Parsed symbol-library entry.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number, center: { x: number, y: number }, width: number, height: number } | null}
     */
    static #bodyBounds(symbol) {
        const points = Shapes.points(symbol)
        if (points.length === 0) return null

        return CircuitJsonSchematicSymbolPreviewBuilder.#boundsFromPoints(
            points
        )
    }

    /**
     * Returns a bounds descriptor for sampled points.
     * @param {{ x: number, y: number }[]} points Sampled points.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number, center: { x: number, y: number }, width: number, height: number }}
     */
    static #boundsFromPoints(points) {
        const xs = points.map((point) => point.x)
        const ys = points.map((point) => point.y)
        const minX = Math.min(...xs)
        const maxX = Math.max(...xs)
        const minY = Math.min(...ys)
        const maxY = Math.max(...ys)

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

    /**
     * Returns the inner point of a pin stub. A pin is oriented from its
     * connection point towards the symbol body.
     * @param {Record<string, unknown>} pin Parsed symbol pin.
     * @returns {{ x: number, y: number }}
     */
    static #pinInnerPoint(pin) {
        const outer = Layout.point(pin.at)
        const length = Primitives.number(pin.length, 0) || 0
        const orientation = String(pin.orientation || 'right')

        if (orientation === 'left') return { x: outer.x - length, y: outer.y }
        if (orientation === 'top') return { x: outer.x, y: outer.y - length }
        if (orientation === 'bottom') return { x: outer.x, y: outer.y + length }
        return { x: outer.x + length, y: outer.y }
    }

    /**
     * Returns a port's side and distance relative to drawn body bounds.
     * @param {{ x: number, y: number }} point Port center.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds Drawn body bounds.
     * @returns {{ side: 'left' | 'right' | 'top' | 'bottom', distance: number }}
     */
    static #portPlacement(point, bounds) {
        const horizontalOverflow =
            point.x < bounds.minX
                ? { side: 'left', distance: bounds.minX - point.x }
                : point.x > bounds.maxX
                  ? { side: 'right', distance: point.x - bounds.maxX }
                  : null
        const verticalOverflow =
            point.y < bounds.minY
                ? { side: 'top', distance: bounds.minY - point.y }
                : point.y > bounds.maxY
                  ? { side: 'bottom', distance: point.y - bounds.maxY }
                  : null
        const placement =
            CircuitJsonSchematicSymbolPreviewBuilder.#dominantOverflow(
                horizontalOverflow,
                verticalOverflow
            ) ||
            CircuitJsonSchematicSymbolPreviewBuilder.#nearestBodySide(
                point,
                bounds
            )

        return {
            side: placement.side,
            distance: Primitives.round(placement.distance)
        }
    }

    /**
     * Returns the larger outside-body overflow, preserving axial pin placement.
     * @param {{ side: string, distance: number } | null} horizontal Horizontal overflow.
     * @param {{ side: string, distance: number } | null} vertical Vertical overflow.
     * @returns {{ side: string, distance: number } | null}
     */
    static #dominantOverflow(horizontal, vertical) {
        if (horizontal && vertical) {
            return horizontal.distance >= vertical.distance
                ? horizontal
                : vertical
        }
        return horizontal || vertical
    }

    /**
     * Returns the nearest body side for ports located inside the body bounds.
     * @param {{ x: number, y: number }} point Port center.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} bounds Drawn body bounds.
     * @returns {{ side: 'left' | 'right' | 'top' | 'bottom', distance: number }}
     */
    static #nearestBodySide(point, bounds) {
        return [
            { side: 'left', distance: Math.abs(point.x - bounds.minX) },
            { side: 'right', distance: Math.abs(point.x - bounds.maxX) },
            { side: 'top', distance: Math.abs(point.y - bounds.minY) },
            { side: 'bottom', distance: Math.abs(point.y - bounds.maxY) }
        ].toSorted((a, b) => {
            return a.distance - b.distance
        })[0]
    }

    /**
     * Returns a Circuit JSON facing direction. A port faces away from the
     * symbol body, while a KiCad pin is oriented towards it.
     * @param {unknown} orientation Parsed orientation.
     * @returns {'up' | 'down' | 'left' | 'right'}
     */
    static #facingDirection(orientation) {
        const normalized = String(orientation || '').toLowerCase()
        if (normalized === 'top') return 'down'
        if (normalized === 'bottom') return 'up'
        if (normalized === 'left') return 'right'
        return 'left'
    }
}
