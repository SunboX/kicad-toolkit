// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives as Primitives } from './CircuitJsonModelAdapterPrimitives.mjs'

/**
 * A drawn shape in millimeters. Its route is the line that its stroke follows.
 * @typedef {{ shape: 'line' | 'arc' | 'circle' | 'polygon' | 'polyline', route: { x: number, y: number }[], strokeWidth: number, isFilled: boolean, start?: object, mid?: object, end?: object, center?: { x: number, y: number }, radius?: number }} CopperShape
 */

/**
 * Builds the rows of shapes that a board or a footprint draws on copper. Such a
 * shape is copper as any track, so its lines are traces and its areas are
 * copper pours. They state in addition which shape they stand for, as the rows
 * of drawings do. Shapes of a footprint name their part and have no net, those
 * of a board may have one.
 */
export class CircuitJsonPcbDrawnCopperBuilder {
    /**
     * Builds the rows of one shape. KiCad draws the line of a filled shape
     * around its area, so a polygon with both has two rows.
     * @param {CopperShape} shape Drawn shape.
     * @param {{ layer: string, componentId?: string, net?: { id: string, name: string, rawName: string }, idOf: (type: string) => string, source: object }} options KiCad layer, owning part, net, names of the rows, and fields that tell their source.
     * @returns {object[]} Rows, or none for a shape without copper.
     */
    static rows(shape, options) {
        const { route, strokeWidth, isFilled } = shape
        if (route.length < 2) return []
        const layer = Primitives.layerName({ layer: options.layer })
        const isArea = isFilled && route.length > 2

        return [
            ...(isArea
                ? [
                      CircuitJsonPcbDrawnCopperBuilder.#area(
                          shape,
                          layer,
                          options
                      )
                  ]
                : []),
            // The area of a circle reaches to the outside of its line.
            ...(strokeWidth > 0 && !(isArea && shape.shape === 'circle')
                ? CircuitJsonPcbDrawnCopperBuilder.#line(shape, layer, options)
                : [])
        ]
    }

    /**
     * Builds the rows of a line. The net of a trace stands in its source trace.
     * @param {CopperShape} shape Drawn shape.
     * @param {string} layer CircuitJSON layer.
     * @param {{ componentId?: string, net?: { id: string, name: string, rawName: string }, idOf: (type: string) => string, source: object }} options Owner, net, names, and source.
     * @returns {object[]}
     */
    static #line(shape, layer, { componentId, net, idOf, source }) {
        const { start, mid, end, center, radius, strokeWidth: width } = shape
        const form =
            shape.shape === 'arc'
                ? { shape: 'arc', start, mid, end }
                : shape.shape === 'circle'
                  ? { shape: 'circle', center, radius }
                  : shape.shape === 'polygon'
                    ? { shape: 'polygon' }
                    : {}

        const sourceTrace = net && {
            type: 'source_trace',
            source_trace_id: idOf('source_trace'),
            connected_source_port_ids: [],
            connected_source_net_ids: [net.id]
        }
        const trace = {
            type: 'pcb_trace',
            pcb_trace_id: idOf('pcb_trace'),
            ...(sourceTrace
                ? { source_trace_id: sourceTrace.source_trace_id }
                : {}),
            ...(componentId ? { pcb_component_id: componentId } : {}),
            ...source,
            ...form,
            stroke_width: width,
            route: shape.route.map(({ x, y }) => ({
                route_type: 'wire',
                x,
                y,
                width,
                layer
            }))
        }
        return sourceTrace ? [sourceTrace, trace] : [trace]
    }

    /**
     * Builds the row of a filled area.
     * @param {CopperShape} shape Drawn shape.
     * @param {string} layer CircuitJSON layer.
     * @param {{ componentId?: string, net?: { id: string, name: string, rawName: string }, idOf: (type: string) => string, source: object }} options Owner, net, names, and source.
     * @returns {object}
     */
    static #area(shape, layer, { componentId, net, idOf, source }) {
        const isCircle = shape.shape === 'circle'
        const radius = isCircle
            ? Primitives.round(shape.radius + shape.strokeWidth / 2)
            : 0
        const { center } = shape

        return {
            type: 'pcb_copper_pour',
            pcb_copper_pour_id: idOf('pcb_copper_pour'),
            ...(componentId ? { pcb_component_id: componentId } : {}),
            ...(net
                ? {
                      net_name: net.name,
                      ...(net.rawName === net.name
                          ? {}
                          : { raw_net_name: net.rawName }),
                      source_net_id: net.id
                  }
                : {}),
            layer,
            ...source,
            shape: 'polygon',
            points: isCircle
                ? shape.route.map(({ x, y }) =>
                      Primitives.point(
                          center.x + ((x - center.x) * radius) / shape.radius,
                          center.y + ((y - center.y) * radius) / shape.radius
                      )
                  )
                : shape.route,
            ...(isCircle ? { center, radius } : {}),
            fill: true,
            stroke_width: 0
        }
    }
}
