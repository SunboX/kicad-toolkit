// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolPinMarks } from '../kicad/KicadSymbolPinMarks.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicSymbolPreviewLayout } from './CircuitJsonSchematicSymbolPreviewLayout.mjs'
import { CircuitJsonSchematicSymbolPreviewShapes } from './CircuitJsonSchematicSymbolPreviewShapes.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const Layout = CircuitJsonSchematicSymbolPreviewLayout
const Shapes = CircuitJsonSchematicSymbolPreviewShapes
const LINE_WIDTH = 0.15
// A port faces away from the symbol body, while a KiCad pin is oriented
// towards it. Both are given in the direction of a sheet.
const AWAY_FROM_BODY = Object.freeze({
    right: Object.freeze({ facing: 'left', x: -1, y: 0 }),
    left: Object.freeze({ facing: 'right', x: 1, y: 0 }),
    top: Object.freeze({ facing: 'down', x: 0, y: 1 }),
    bottom: Object.freeze({ facing: 'up', x: 0, y: -1 })
})

/**
 * Draws the pins of one unit of a library symbol.
 */
export class CircuitJsonSchematicSymbolPreviewPins {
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
     * Returns the number of a pin. KiCad stores a tilde for pins without one.
     * @param {Record<string, unknown>} pin Parsed symbol pin.
     * @returns {string}
     */
    static pinNumber(pin) {
        const number = String(pin.number ?? '').trim()
        return number === '~' ? '' : number
    }

    /**
     * Returns what tells a pin from the others of its symbol: its number, or
     * its position if it has none.
     * @param {Record<string, unknown>} pin Parsed symbol pin.
     * @param {number} index Position of the pin in the symbol.
     * @returns {string}
     */
    static pinKey(pin, index) {
        const number = CircuitJsonSchematicSymbolPreviewPins.pinNumber(pin)
        return number ? 'number ' + number : 'position ' + index
    }

    /**
     * Returns the ports and the lines of the pins. A hidden pin has a port, but
     * nothing of it is drawn.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {{ schematic_component_id: string, schematic_symbol_id: string }} owner Component and symbol the rows belong to.
     * @param {Map<string, string>} sourcePortIds Source port ids by pin key.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }} body Drawn body bounds.
     * @returns {object[]}
     */
    static rows(idScope, symbol, owner, sourcePortIds, body) {
        return CircuitJsonSchematicSymbolPreviewPins.#pins(
            symbol,
            sourcePortIds
        ).flatMap(({ pin, sourcePortId, outer, away, marks }) => {
            const placement =
                CircuitJsonSchematicSymbolPreviewPins.#portPlacement(
                    outer,
                    body
                )
            const port = {
                type: 'schematic_port',
                schematic_port_id: Primitives.id(idScope, [
                    'schematic_port',
                    'library_symbol',
                    sourcePortId
                ]),
                ...owner,
                source_port_id: sourcePortId,
                center: outer,
                facing_direction: away.facing,
                side_of_component: placement.side,
                distance_from_component_edge: placement.distance,
                display_pin_label: CircuitJsonSchematicSymbolPreviewPins.#label(
                    symbol,
                    pin
                )
            }
            if (pin.hidden) return [port]
            const line = {
                type: 'schematic_line',
                schematic_line_id: Primitives.id(idScope, [
                    'schematic_line',
                    'library_pin',
                    sourcePortId
                ]),
                ...owner,
                x1: outer.x,
                y1: outer.y,
                x2: marks.start.x,
                y2: marks.start.y,
                stroke_width: LINE_WIDTH,
                color: Shapes.ink,
                is_dashed: false
            }
            return [port, line]
        })
    }

    /**
     * Returns the marks at the pins, such as the circle of an inverted one.
     * Some of them lie on the body, so they have to follow its areas. A line
     * row would not do: the renderers of CircuitJSON paint it below all areas.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {{ schematic_component_id: string, schematic_symbol_id: string }} owner Component and symbol the rows belong to.
     * @param {Map<string, string>} sourcePortIds Source port ids by pin key.
     * @returns {object[]}
     */
    static markRows(idScope, symbol, owner, sourcePortIds) {
        const place = ({ x, y }) => Primitives.point(x, y)
        const row = (type, sourcePortId, order, fields) => ({
            type,
            [type + '_id']: Primitives.id(idScope, [
                type,
                'library_pin',
                sourcePortId,
                ...order
            ]),
            ...owner,
            ...fields,
            stroke_width: LINE_WIDTH,
            is_filled: false
        })
        return CircuitJsonSchematicSymbolPreviewPins.#pins(
            symbol,
            sourcePortIds
        )
            .filter(({ pin }) => !pin.hidden)
            .flatMap(({ sourcePortId, marks }) => [
                ...marks.circles.map(({ center, radius }) =>
                    row('schematic_circle', sourcePortId, [], {
                        center: place(center),
                        radius,
                        color: Shapes.ink
                    })
                ),
                ...marks.lines.map((points, index) =>
                    row('schematic_path', sourcePortId, [index], {
                        points: points.map(place),
                        stroke_color: Shapes.ink
                    })
                )
            ])
    }

    /**
     * Returns the outer ends of the pins and points around their marks.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @returns {{ x: number, y: number }[]}
     */
    static points(symbol) {
        return Primitives.array(symbol.pins).flatMap((pin) => {
            const { outer, marks } =
                CircuitJsonSchematicSymbolPreviewPins.#geometry(pin)
            if (pin.hidden) return [outer]
            return [
                outer,
                ...marks.circles.flatMap(({ center, radius }) =>
                    [-radius, radius].map((reach) => ({
                        x: center.x + reach,
                        y: center.y + reach
                    }))
                ),
                ...marks.lines.flat()
            ]
        })
    }

    /**
     * Lists the pins that have a source port with everything their rows need.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {Map<string, string>} sourcePortIds Source port ids by pin key.
     * @returns {object[]}
     */
    static #pins(symbol, sourcePortIds) {
        return Primitives.array(symbol.pins)
            .map((pin) => ({
                pin,
                sourcePortId: sourcePortIds.get(
                    CircuitJsonSchematicSymbolPreviewPins.pinKey(pin, pin.index)
                ),
                ...CircuitJsonSchematicSymbolPreviewPins.#geometry(pin)
            }))
            .filter(({ sourcePortId }) => sourcePortId)
    }

    /**
     * Returns the connection point of a pin, the direction it faces, and its
     * marks. A pin is oriented from its connection point towards the body.
     * @param {Record<string, any>} pin Parsed symbol pin.
     * @returns {{ outer: { x: number, y: number }, away: { facing: string, x: number, y: number }, marks: { start: { x: number, y: number }, circles: object[], lines: { x: number, y: number }[][] } }}
     */
    static #geometry(pin) {
        const outer = Layout.point(pin.at)
        const away = AWAY_FROM_BODY[pin.orientation] || AWAY_FROM_BODY.right
        const length = Primitives.number(pin.length, 0) || 0
        const inner = {
            x: outer.x - length * away.x,
            y: outer.y - length * away.y
        }
        return {
            outer,
            away,
            marks: KicadSymbolPinMarks.of(pin, inner, outer, away)
        }
    }

    /**
     * Returns the text KiCad shows at a pin: its name, or else its number.
     * @param {Record<string, unknown>} symbol Drawing of one unit.
     * @param {Record<string, unknown>} pin Parsed symbol pin.
     * @returns {string}
     */
    static #label(symbol, pin) {
        if (pin.hidden) return ''
        const name = symbol.pinNamesHidden
            ? ''
            : CircuitJsonSchematicSymbolPreviewPins.pinName(pin)
        const number = symbol.pinNumbersHidden
            ? ''
            : CircuitJsonSchematicSymbolPreviewPins.pinNumber(pin)
        return name || number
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
            CircuitJsonSchematicSymbolPreviewPins.#dominantOverflow(
                horizontalOverflow,
                verticalOverflow
            ) ||
            CircuitJsonSchematicSymbolPreviewPins.#nearestBodySide(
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
        ].sort((a, b) => {
            return a.distance - b.distance
        })[0]
    }
}

Object.freeze(CircuitJsonSchematicSymbolPreviewPins.prototype)
Object.freeze(CircuitJsonSchematicSymbolPreviewPins)
