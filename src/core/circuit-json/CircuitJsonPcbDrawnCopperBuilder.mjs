// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadPcbDashedStroke } from '../kicad/KicadPcbDashedStroke.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from './CircuitJsonModelAdapterPrimitives.mjs'

/**
 * A drawn shape in millimeters. Its route is the line that its stroke follows.
 * @typedef {{ shape: 'line' | 'arc' | 'circle' | 'polygon' | 'polyline', route: { x: number, y: number }[], strokeWidth: number, isFilled: boolean, holes?: { x: number, y: number }[][], start?: object, mid?: object, end?: object, center?: { x: number, y: number }, radius?: number }} CopperShape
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
     * Builds the fields of copper without solder mask on it.
     * @param {{ hasMaskOpening?: boolean, maskMargin?: number }} copper Parsed shape or track.
     * @returns {{ is_covered_with_solder_mask?: false, solder_mask_margin?: number }}
     */
    static opening({ hasMaskOpening, maskMargin }) {
        if (!hasMaskOpening) return {}
        return {
            is_covered_with_solder_mask: false,
            ...(maskMargin ? { solder_mask_margin: maskMargin } : {})
        }
    }

    /**
     * Splits a drawing into the lines and areas that it draws. Dashed shapes
     * have gaps, and barcodes, dimensions, and markers have parts.
     * @param {object} drawing Parsed drawing.
     * @returns {object[]} Drawings without gaps.
     */
    static pieces(drawing) {
        if (!drawing.strokes && !drawing.areas) {
            return KicadPcbDashedStroke.pieces(drawing)
        }
        const { areas = [], strokes = [], points, fill, ...common } = drawing
        return [
            ...areas.map((rings, index) => ({
                ...common,
                id: `${drawing.id}:area:${index}`,
                type: 'area',
                rings,
                strokeWidth: 0,
                fill: true
            })),
            ...strokes.map((stroke, index) => ({
                ...common,
                id: `${drawing.id}:stroke:${index}`,
                ...(stroke.length === 2
                    ? { type: 'line', start: stroke[0], end: stroke[1] }
                    : { type: 'polyline', points: stroke })
            }))
        ]
    }

    /**
     * Builds the rows of one shape. KiCad draws the line of a filled shape
     * around its area, so a polygon with both has two rows. The line names its
     * area then, since both are one shape.
     * @param {CopperShape} shape Drawn shape.
     * @param {{ layer: string, componentId?: string, net?: { id: string, name: string, rawName: string }, idOf: (type: string) => string, source: object }} options KiCad layer, owning part, net, names of the rows, and fields that tell their source.
     * @returns {object[]} Rows, or none for a shape without copper.
     */
    static rows(shape, options) {
        const { route, strokeWidth, isFilled } = shape
        if (route.length < 2) return []
        const layer = Primitives.layerName({ layer: options.layer })
        const area =
            isFilled && route.length > 2
                ? CircuitJsonPcbDrawnCopperBuilder.#area(shape, layer, options)
                : null

        return [
            ...(area ? [area] : []),
            // The area of a circle reaches to the outside of its line.
            ...(strokeWidth > 0 && !(area && shape.shape === 'circle')
                ? CircuitJsonPcbDrawnCopperBuilder.#line(
                      shape,
                      layer,
                      options,
                      area?.pcb_copper_pour_id
                  )
                : [])
        ]
    }

    /**
     * Builds the rows of a line. The net of a trace stands in its source trace.
     * @param {CopperShape} shape Drawn shape.
     * @param {string} layer CircuitJSON layer.
     * @param {{ componentId?: string, opening?: object, net?: { id: string, name: string, rawName: string }, idOf: (type: string) => string, source: object }} options Owner, solder mask, net, names, and source.
     * @param {string} [areaId] Copper pour that the line surrounds.
     * @returns {object[]}
     */
    static #line(shape, layer, options, areaId) {
        const { componentId, opening, net, idOf, source } = options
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
            ...(areaId ? { pcb_copper_pour_id: areaId } : {}),
            ...source,
            ...form,
            ...opening,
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
     * @param {{ componentId?: string, opening?: object, net?: { id: string, name: string, rawName: string }, idOf: (type: string) => string, source: object }} options Owner, solder mask, net, names, and source.
     * @returns {object}
     */
    static #area(shape, layer, options) {
        const { componentId, opening, net, idOf, source } = options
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
            ...(shape.holes?.length
                ? {
                      shape: 'brep',
                      brep_shape: {
                          outer_ring: { vertices: shape.route },
                          inner_rings: shape.holes.map((vertices) => ({
                              vertices
                          }))
                      }
                  }
                : { shape: 'polygon' }),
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
            ...(opening?.is_covered_with_solder_mask === false
                ? { ...opening, covered_with_solder_mask: false }
                : {}),
            stroke_width: 0
        }
    }
}
