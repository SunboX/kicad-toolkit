// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbRowTransform as RowTransform } from './CircuitJsonKicadProjectPcbRowTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Builds circles, arcs, and polygons of drawn paths.
 *
 * CircuitJSON draws a path as a route of straight lines. Rows of the toolkits
 * state in addition which shape the route stands for, so KiCad gets the shape
 * and not its pieces.
 */
export class CircuitJsonKicadProjectPcbShapeBuilder {
    /**
     * Builds the node of a shape that a path states.
     * @param {object} element Path element.
     * @param {{ prefix: 'fp' | 'gr', place: (point: { x: number, y: number }) => { x: number, y: number }, tail: Array[] }} options Kind of node, conversion of board points into its frame, and the nodes for stroke, layer, and id.
     * @returns {Array | null} Node, or nothing for a path that is only a route.
     */
    static node(element, options) {
        if (!/_(?:path|outline|trace|copper_pour)$/u.test(element.type)) {
            return null
        }
        const points = CircuitJsonKicadProjectPcbShapeBuilder.#points(
            element
        ).map((point) => options.place(point))
        if (!points.length) return null

        const [stroke, ...identity] = options.tail
        const shape = CircuitJsonKicadProjectPcbShapeBuilder.#shapeOf(element)
        const names =
            shape === 'arc'
                ? ['start', 'mid', 'end']
                : shape === 'circle'
                  ? ['center', 'end']
                  : []
        return [
            options.prefix + '_' + (names.length ? shape : 'poly'),
            ...(names.length
                ? names.map((name, index) => [
                      name,
                      points[index].x,
                      points[index].y
                  ])
                : [
                      [
                          'pts',
                          ...points.map((point) => ['xy', point.x, point.y])
                      ]
                  ]),
            stroke,
            ...(shape === 'arc'
                ? []
                : [CircuitJsonKicadProjectPcbShapeBuilder.fillNode(element)]),
            ...identity
        ]
    }

    /**
     * Builds the node of a rectangle with round corners. One with round ends
     * is a circle or a line with the width of the shape, as KiCad draws it.
     * @param {object} element Drawn element with a center and sizes.
     * @param {{ prefix: 'fp' | 'gr', place: (point: { x: number, y: number }) => { x: number, y: number }, tail: Array[] }} options Kind of node, conversion of board points into its frame, and the nodes for stroke, layer, and id.
     * @returns {Array | null} Node, or nothing for a shape with sharp corners.
     */
    static roundedNode(element, options) {
        const center = Utils.point(element.center || element)
        const width = Utils.number(element.width, 0)
        const height = Utils.number(element.height, 0)
        const half = Math.min(width, height) / 2
        const radius = /_pill$/u.test(element.type)
            ? half
            : Math.min(half, Utils.number(element.corner_radius, 0))
        if (!center || !(radius > 0)) return null

        const turn = new RowTransform({
            turn: Utils.number(element.ccw_rotation ?? element.rotation, 0)
        })
        const at = (x, y) => {
            const vector = turn.vector(x, y)
            const { x: placedX, y: placedY } = options.place({
                x: center.x + vector.x,
                y: center.y + vector.y
            })
            return [Utils.round(placedX), Utils.round(placedY)]
        }
        const [stroke, ...identity] = options.tail
        const fill = CircuitJsonKicadProjectPcbShapeBuilder.fillNode(element)
        const [x, y] = [width / 2 - radius, height / 2 - radius]

        if (isNone(x) && isNone(y)) {
            const [middleX, middleY] = at(0, 0)
            return [
                options.prefix + '_circle',
                ['center', middleX, middleY],
                ['end', Utils.round(middleX + radius), middleY],
                stroke,
                fill,
                ...identity
            ]
        }
        if (
            (isNone(x) || isNone(y)) &&
            CircuitJsonKicadProjectPcbShapeBuilder.isFilled(element)
        ) {
            return [
                options.prefix + '_line',
                ['start', ...at(-x, -y)],
                ['end', ...at(x, y)],
                [
                    'stroke',
                    ['width', Utils.round(radius * 2 + Number(stroke[1][1]))],
                    ['type', 'solid']
                ],
                ...identity
            ]
        }
        const corner = (right, up, angle) => {
            const point = (degrees) => {
                const radians = (degrees * Math.PI) / 180
                return at(
                    right * x + radius * Math.cos(radians),
                    up * y + radius * Math.sin(radians)
                )
            }
            return [
                'arc',
                ['start', ...point(angle)],
                ['mid', ...point(angle + 45)],
                ['end', ...point(angle + 90)]
            ]
        }
        return [
            options.prefix + '_poly',
            [
                'pts',
                corner(1, 1, 0),
                corner(-1, 1, 90),
                corner(-1, -1, 180),
                corner(1, -1, 270)
            ],
            stroke,
            fill,
            ...identity
        ]
    }

    /**
     * Returns whether a shape is filled. CircuitJSON states it as `is_filled`,
     * the toolkits as `fill`, also for types that have no filled shapes there.
     * A pill has no other kind.
     * @param {object} element Drawn element.
     * @returns {boolean}
     */
    static isFilled(element) {
        const stated = element.fill ?? element.is_filled
        return stated === undefined
            ? /_pill$/u.test(Utils.text(element.type))
            : stated === true
    }

    /**
     * Builds the node that tells whether a shape is filled.
     * @param {object} element Drawn element.
     * @returns {Array}
     */
    static fillNode(element) {
        return [
            'fill',
            CircuitJsonKicadProjectPcbShapeBuilder.isFilled(element)
                ? 'solid'
                : 'none'
        ]
    }

    /**
     * Resolves the line around a filled shape. CircuitJSON gives every shape a
     * width for its line, also where it draws none.
     * @param {object} element Drawn element.
     * @returns {number | undefined} Zero without a line, or nothing if the stated width counts.
     */
    static strokeOfFill(element) {
        const isPlain =
            element.has_stroke === false ||
            (element.has_stroke === undefined &&
                (element.is_filled === true ||
                    /_pill$/u.test(Utils.text(element.type))))
        return isPlain &&
            CircuitJsonKicadProjectPcbShapeBuilder.isFilled(element)
            ? 0
            : undefined
    }

    /**
     * Names the shape of a path. Copper pours know no circles, so a round one
     * is a polygon that states its center and its radius.
     * @param {object} element Path element.
     * @returns {string | undefined}
     */
    static #shapeOf(element) {
        return element.type === 'pcb_copper_pour' && element.radius > 0
            ? 'circle'
            : element.shape
    }

    /**
     * Resolves the points that define the shape of a path.
     * @param {object} element Path element.
     * @returns {{ x: number, y: number }[]} Points, or none without a shape.
     */
    static #points(element) {
        const shape = CircuitJsonKicadProjectPcbShapeBuilder.#shapeOf(element)
        if (shape === 'arc') {
            const points = [element.start, element.mid, element.end].map(
                (point) => Utils.point(point)
            )
            return points.every(Boolean) ? points : []
        }
        if (shape === 'circle') {
            const center = Utils.point(element.center)
            const radius = Utils.number(element.radius, 0)
            return center && radius > 0
                ? [center, { x: Utils.round(center.x + radius), y: center.y }]
                : []
        }
        const points =
            shape === 'polygon'
                ? Utils.points(element, ['points', 'route'])
                : []
        return points.length >= 3 ? points : []
    }
}

/**
 * Returns whether a length is shorter than any that KiCad draws.
 * @param {number} value Length in millimeters.
 * @returns {boolean}
 */
function isNone(value) {
    return value < 0.0001
}
