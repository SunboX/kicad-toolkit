// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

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
        if (!/_(?:path|outline)$/u.test(element.type)) return null
        const points = CircuitJsonKicadProjectPcbShapeBuilder.#points(
            element
        ).map((point) => options.place(point))
        if (!points.length) return null

        const [stroke, ...identity] = options.tail
        const shape = element.shape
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
     * Builds the node that tells whether a shape is filled.
     * @param {object} element Drawn element.
     * @returns {Array}
     */
    static fillNode(element) {
        return ['fill', element.fill === true ? 'solid' : 'none']
    }

    /**
     * Resolves the points that define the shape of a path.
     * @param {object} element Path element.
     * @returns {{ x: number, y: number }[]} Points, or none without a shape.
     */
    static #points(element) {
        if (element.shape === 'arc') {
            const points = [element.start, element.mid, element.end].map(
                (point) => Utils.point(point)
            )
            return points.every(Boolean) ? points : []
        }
        if (element.shape === 'circle') {
            const center = Utils.point(element.center)
            const radius = Utils.number(element.radius, 0)
            return center && radius > 0
                ? [center, { x: Utils.round(center.x + radius), y: center.y }]
                : []
        }
        const points =
            element.shape === 'polygon'
                ? Utils.points(element, ['points', 'route'])
                : []
        return points.length >= 3 ? points : []
    }
}
