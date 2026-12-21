// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Knows which points of a sheet the rows of a CircuitJSON schematic reach.
 */
export class CircuitJsonKicadProjectSchematicExtent {
    /**
     * Returns the bounds around all given rows.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static bounds(elements) {
        let bounds = null
        for (const element of elements) {
            for (const point of CircuitJsonKicadProjectSchematicExtent.points(
                element
            )) {
                bounds = bounds
                    ? {
                          minX: Math.min(bounds.minX, point.x),
                          minY: Math.min(bounds.minY, point.y),
                          maxX: Math.max(bounds.maxX, point.x),
                          maxY: Math.max(bounds.maxY, point.y)
                      }
                    : {
                          minX: point.x,
                          minY: point.y,
                          maxX: point.x,
                          maxY: point.y
                      }
            }
        }
        return bounds
    }

    /**
     * Returns the points that one row reaches.
     * @param {object} element CircuitJSON row.
     * @returns {{ x: number, y: number }[]}
     */
    static points(element) {
        switch (element?.type) {
            case 'schematic_component':
                return CircuitJsonKicadProjectSchematicExtent.#boxPoints(
                    element,
                    element.size?.width ?? element.width,
                    element.size?.height ?? element.height
                )
            case 'schematic_rect':
            case 'schematic_box':
            case 'schematic_sheet_symbol':
            case 'schematic_table_cell':
                return CircuitJsonKicadProjectSchematicExtent.#boxPoints(
                    element,
                    element.width,
                    element.height
                )
            case 'schematic_circle':
            case 'schematic_arc': {
                const radius = Utils.number(
                    element.radius,
                    Utils.number(element.diameter, 0) / 2
                )
                return CircuitJsonKicadProjectSchematicExtent.#boxPoints(
                    element,
                    radius * 2,
                    radius * 2
                )
            }
            case 'schematic_line':
            case 'schematic_trace':
            case 'schematic_path':
                return CircuitJsonKicadProjectSchematicExtent.linePoints(
                    element
                )
            case 'schematic_port':
            case 'schematic_text':
            case 'schematic_net_label': {
                const point = Utils.point(
                    element.position || element.anchor_position || element
                )
                return point ? [point] : []
            }
            default:
                return []
        }
    }

    /**
     * Returns the points of a line, a path, or a trace.
     * @param {object} element Line, path, or trace row.
     * @returns {{ x: number, y: number }[]}
     */
    static linePoints(element) {
        if (Array.isArray(element.edges)) {
            return element.edges.flatMap((edge) =>
                [
                    Utils.point(edge?.from || edge?.start),
                    Utils.point(edge?.to || edge?.end)
                ].filter(Boolean)
            )
        }
        const points = [
            element.points,
            element.route,
            element.vertices,
            element.outline
        ].find((candidate) => Array.isArray(candidate))
        if (points?.length) {
            return points.map((point) => Utils.point(point)).filter(Boolean)
        }
        return [
            Utils.point({
                x: element.x1 ?? element.start?.x,
                y: element.y1 ?? element.start?.y
            }),
            Utils.point({
                x: element.x2 ?? element.end?.x,
                y: element.y2 ?? element.end?.y
            })
        ].filter(Boolean)
    }

    /**
     * Returns two opposite corners of a box around the center of a row.
     * @param {object} element Row with a center.
     * @param {unknown} widthValue Width of the box.
     * @param {unknown} heightValue Height of the box.
     * @returns {{ x: number, y: number }[]}
     */
    static #boxPoints(element, widthValue, heightValue) {
        const center = Utils.point(element)
        if (!center) return []
        const width = Utils.number(widthValue, 0)
        const height = Utils.number(heightValue, 0)
        return [
            { x: center.x - width / 2, y: center.y - height / 2 },
            { x: center.x + width / 2, y: center.y + height / 2 }
        ]
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicExtent.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicExtent)
