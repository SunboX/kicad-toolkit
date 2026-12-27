// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicArcBuilder as ArcBuilder } from './CircuitJsonKicadProjectSchematicArcBuilder.mjs'
import { CircuitJsonKicadProjectSchematicExtent as Extent } from './CircuitJsonKicadProjectSchematicExtent.mjs'
import { CircuitJsonKicadProjectSchematicStyle as Style } from './CircuitJsonKicadProjectSchematicStyle.mjs'
import { CircuitJsonKicadProjectSchematicTextStyle as TextStyle } from './CircuitJsonKicadProjectSchematicTextStyle.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'
import { KicadRectangle } from './KicadRectangle.mjs'

const SHAPE_TYPES = new Set([
    'schematic_path',
    'schematic_line',
    'schematic_circle',
    'schematic_arc',
    'schematic_rect',
    'schematic_box',
    'schematic_text'
])
const DEFAULT_WIDTH = 4
const DEFAULT_HEIGHT = 3
const DEFAULT_RADIUS = 0.5
// KiCad stores the angle of a text in a symbol in tenths of a degree.
const UPWARDS_IN_SYMBOL = 900
const UPWARDS_ON_SHEET = 90

/**
 * Turns the drawing rows of a schematic into KiCad shapes. Symbols and sheets
 * know the same shapes, only their points lie in different places.
 */
export class CircuitJsonKicadProjectSchematicShapes {
    /**
     * Tells whether a row draws a shape or a text.
     * @param {object} element CircuitJSON row.
     * @returns {boolean}
     */
    static isShape(element) {
        return SHAPE_TYPES.has(element?.type)
    }

    /**
     * Describes where the shapes of a symbol go.
     * @param {{ localPoint: Function, length: Function, isYDown: boolean, outlinesAsStated: boolean }} transform Schematic transform.
     * @param {{ x: number, y: number }} origin Origin of the symbol in the rows.
     * @returns {object}
     */
    static inSymbol(transform, origin) {
        return {
            isSymbol: true,
            isYDown: transform.isYDown,
            outlinesAsStated: transform.outlinesAsStated,
            point: (point) => transform.localPoint(origin, point),
            length: (length) => transform.length(length)
        }
    }

    /**
     * Describes where the shapes of a symbol go whose origin lies at a point of
     * the sheet.
     * @param {{ pagePoint: Function, length: Function, isYDown: boolean, outlinesAsStated: boolean }} transform Schematic transform.
     * @param {{ x: number, y: number }} origin Origin of the symbol on the sheet.
     * @returns {object}
     */
    static aroundPagePoint(transform, origin) {
        return {
            isSymbol: true,
            isYDown: transform.isYDown,
            outlinesAsStated: transform.outlinesAsStated,
            point: (point) => {
                const { x, y } = transform.pagePoint(point)
                return {
                    x: Utils.round(x - origin.x),
                    y: Utils.round(origin.y - y)
                }
            },
            length: (length) => transform.length(length)
        }
    }

    /**
     * Describes where one shape of a sheet goes.
     * @param {{ pagePoint: Function, length: Function, isYDown: boolean, outlinesAsStated: boolean }} transform Schematic transform.
     * @param {string} seed Seed of the unique id.
     * @returns {object}
     */
    static onSheet(transform, seed) {
        return {
            isSymbol: false,
            isYDown: transform.isYDown,
            outlinesAsStated: transform.outlinesAsStated,
            point: (point) => transform.pagePoint(point),
            length: (length) => transform.length(length),
            uuid: Utils.uuid(seed)
        }
    }

    /**
     * Builds the KiCad node of one drawing row.
     * @param {object} element Drawing row.
     * @param {object} place Place of the shape.
     * @returns {Array | null}
     */
    static node(element, place) {
        switch (element?.type) {
            case 'schematic_line':
            case 'schematic_path':
                return CircuitJsonKicadProjectSchematicShapes.#polyline(
                    element,
                    Extent.linePoints(element),
                    place
                )
            case 'schematic_circle':
                return CircuitJsonKicadProjectSchematicShapes.#circle(
                    element,
                    place
                )
            case 'schematic_arc':
                return ArcBuilder.node(element, place)
            case 'schematic_rect':
            case 'schematic_box':
                return CircuitJsonKicadProjectSchematicShapes.#rectangle(
                    element,
                    place
                )
            case 'schematic_text':
                return CircuitJsonKicadProjectSchematicShapes.text(
                    element,
                    place
                )
            default:
                return null
        }
    }

    /**
     * Builds one text node.
     * @param {object} element Text row.
     * @param {object} place Place of the shape.
     * @returns {Array | null}
     */
    static text(element, place) {
        const point = Utils.point(
            element.anchor_position || element.position || element
        )
        const text = Utils.text(element.text || element.value)
        if (!point || !text) return null
        const output = place.point(point)
        const upwards = place.isSymbol ? UPWARDS_IN_SYMBOL : UPWARDS_ON_SHEET
        return [
            'text',
            text,
            [
                'at',
                output.x,
                output.y,
                TextStyle.placement(element).isUpwards ? upwards : 0
            ],
            TextStyle.effectsNode(element, place.length),
            ...CircuitJsonKicadProjectSchematicShapes.#uuidNodes(place)
        ]
    }

    /**
     * Builds one polyline node. A filled path is an area, so its outline ends
     * where it started, unless the rows state every point of the outline. KiCad
     * fills an open line up to the straight line through its ends.
     * @param {object} element Line or path row.
     * @param {{ x: number, y: number }[]} points Points of the line.
     * @param {object} place Place of the shape.
     * @returns {Array | null}
     */
    static #polyline(element, points, place) {
        if (points.length < 2) return null
        const first = points[0]
        const last = points.at(-1)
        const isOpenArea =
            element.is_filled === true &&
            !place.outlinesAsStated &&
            points.length > 2 &&
            (first.x !== last.x || first.y !== last.y)
        return [
            'polyline',
            [
                'pts',
                ...(isOpenArea ? [...points, first] : points).map((point) => {
                    const output = place.point(point)
                    return ['xy', output.x, output.y]
                })
            ],
            ...CircuitJsonKicadProjectSchematicShapes.#styleNodes(
                element,
                place
            )
        ]
    }

    /**
     * Builds one circle node.
     * @param {object} element Circle row.
     * @param {object} place Place of the shape.
     * @returns {Array | null}
     */
    static #circle(element, place) {
        const point = Utils.point(element.center || element)
        if (!point) return null
        const center = place.point(point)
        return [
            'circle',
            ['center', center.x, center.y],
            [
                'radius',
                place.length(
                    Utils.number(
                        element.radius,
                        Utils.number(element.diameter, DEFAULT_RADIUS * 2) / 2
                    )
                )
            ],
            ...CircuitJsonKicadProjectSchematicShapes.#styleNodes(
                element,
                place
            )
        ]
    }

    /**
     * Builds one rectangle node. KiCad knows upright rectangles only, and round
     * corners since version 10, so any other one becomes a closed line.
     * @param {object} element Rectangle row.
     * @param {object} place Place of the shape.
     * @returns {Array | null}
     */
    static #rectangle(element, place) {
        const center = Utils.point(element.center || element)
        if (!center) return null
        const halfWidth = Utils.number(element.width, DEFAULT_WIDTH) / 2
        const halfHeight = Utils.number(element.height, DEFAULT_HEIGHT) / 2
        const rotation = Utils.number(element.rotation, 0)
        const angle = ((place.isYDown ? 1 : -1) * rotation * Math.PI) / 180
        const cosine = Utils.round(Math.cos(angle))
        const sine = Utils.round(Math.sin(angle))
        const outline = KicadRectangle.points([
            'rectangle',
            ['start', -halfWidth, -halfHeight],
            ['end', halfWidth, halfHeight],
            ['radius', Utils.number(element.corner_radius, 0)]
        ]).map(({ x, y }) => ({
            x: center.x + x * cosine - y * sine,
            y: center.y + x * sine + y * cosine
        }))
        if (rotation % 90 || outline.length > 4) {
            return CircuitJsonKicadProjectSchematicShapes.#polyline(
                element,
                [...outline, outline[0]],
                place
            )
        }

        const [first, , second] = outline.map((corner) => place.point(corner))
        return [
            'rectangle',
            ['start', Math.min(first.x, second.x), Math.min(first.y, second.y)],
            ['end', Math.max(first.x, second.x), Math.max(first.y, second.y)],
            ...CircuitJsonKicadProjectSchematicShapes.#styleNodes(
                element,
                place
            )
        ]
    }

    /**
     * Builds line, fill, and unique id of a shape.
     * @param {object} element Drawing row.
     * @param {object} place Place of the shape.
     * @returns {Array[]}
     */
    static #styleNodes(element, place) {
        return [
            Style.strokeNode(element, place.length),
            Style.fillNode(element),
            ...CircuitJsonKicadProjectSchematicShapes.#uuidNodes(place)
        ]
    }

    /**
     * Builds the unique id that KiCad gives to the items of a sheet.
     * @param {object} place Place of the shape.
     * @returns {Array[]}
     */
    static #uuidNodes(place) {
        return place.uuid ? [['uuid', place.uuid]] : []
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicShapes.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicShapes)
