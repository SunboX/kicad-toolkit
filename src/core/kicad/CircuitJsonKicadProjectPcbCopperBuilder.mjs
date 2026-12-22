// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbLayers as Layers } from './CircuitJsonKicadProjectPcbLayers.mjs'
import { CircuitJsonKicadProjectPcbNetResolver as NetResolver } from './CircuitJsonKicadProjectPcbNetResolver.mjs'
import { CircuitJsonKicadProjectPcbRows as PcbRows } from './CircuitJsonKicadProjectPcbRows.mjs'
import { CircuitJsonKicadProjectPcbShapeBuilder as ShapeBuilder } from './CircuitJsonKicadProjectPcbShapeBuilder.mjs'
import { CircuitJsonKicadProjectPcbZoneBuilder as ZoneBuilder } from './CircuitJsonKicadProjectPcbZoneBuilder.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Builds the shapes that footprints draw on copper from the traces and the
 * copper pours of their parts.
 */
export class CircuitJsonKicadProjectPcbCopperBuilder {
    /**
     * Returns whether a row is copper that a footprint draws on a board. Any
     * trace is a track there, unless it comes from a drawing of a footprint,
     * which has no net.
     * @param {object} context Export context.
     * @param {object} element PCB row.
     * @returns {boolean}
     */
    static isDrawn(context, element) {
        if (!Utils.text(element?.pcb_component_id)) return false
        if (element.type === 'pcb_trace') {
            return (
                /^fp_/u.test(Utils.text(element.source_type)) &&
                !NetResolver.netName(context, element)
            )
        }
        return (
            element.type === 'pcb_copper_pour' &&
            Boolean(CircuitJsonKicadProjectPcbCopperBuilder.#area(element))
        )
    }

    /**
     * Builds the copper shapes of one footprint. In a library all copper of
     * the part belongs to it.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @param {{ isLibrary: boolean, segments: (trace: object) => Array[] }} options Kind of footprint, and the builder of the segments of a trace.
     * @returns {Array[]}
     */
    static nodes(context, row, { isLibrary, segments }) {
        const component = row.pcbComponent || {}

        return PcbRows.owned(context, row).flatMap(({ element }) => {
            if (
                !['pcb_trace', 'pcb_copper_pour'].includes(element.type) ||
                !(
                    isLibrary ||
                    CircuitJsonKicadProjectPcbCopperBuilder.isDrawn(
                        context,
                        element
                    )
                )
            ) {
                return []
            }
            if (element.type === 'pcb_copper_pour') {
                const area =
                    CircuitJsonKicadProjectPcbCopperBuilder.#area(element)
                return area
                    ? [
                          CircuitJsonKicadProjectPcbCopperBuilder.#shape(
                              component,
                              area,
                              0
                          )
                      ]
                    : []
            }
            const shape =
                element.shape &&
                CircuitJsonKicadProjectPcbCopperBuilder.#shape(
                    component,
                    element,
                    Utils.number(
                        element.stroke_width ?? element.route?.[0]?.width,
                        0.25
                    )
                )
            return shape
                ? [shape]
                : CircuitJsonKicadProjectPcbCopperBuilder.#lines(
                      component,
                      element,
                      segments(element)
                  )
        })
    }

    /**
     * Describes a copper pour as one filled shape.
     * @param {object} element Copper pour.
     * @returns {object | null} Row, or nothing for an area with holes, which no shape of a footprint has.
     */
    static #area(element) {
        const { outer, inner } = ZoneBuilder.rings(element)
        return outer.length > 2 && !inner.length
            ? {
                  ...element,
                  shape: 'polygon',
                  points: outer,
                  fill: true
              }
            : null
    }

    /**
     * Builds the node of one shape.
     * @param {object} component PCB component row.
     * @param {object} element Trace or copper pour that states a shape.
     * @param {number} width Width of its line.
     * @returns {Array | null} Node, or nothing for a row without a shape.
     */
    static #shape(component, element, width) {
        return ShapeBuilder.node(element, {
            prefix: 'fp',
            place: (point) => PcbRows.localPoint(component, point),
            tail: [
                ['stroke', ['width', width], ['type', 'solid']],
                [
                    'layer',
                    Layers.copper(element.layer ?? element.route?.[0]?.layer)
                ],
                CircuitJsonKicadProjectPcbCopperBuilder.#uuid(element, 0)
            ]
        })
    }

    /**
     * Builds the segments of a trace as lines of its footprint.
     * @param {object} component PCB component row.
     * @param {object} element Trace.
     * @param {Array[]} segments Segment nodes in places of the board.
     * @returns {Array[]}
     */
    static #lines(component, element, segments) {
        const place = ([name, x, y]) => {
            const point = PcbRows.localPoint(component, { x, y: -y })
            return [name, point.x, point.y]
        }
        return segments.map(([, start, end, width, layer], index) => [
            'fp_line',
            place(start),
            place(end),
            ['stroke', width, ['type', 'solid']],
            layer,
            CircuitJsonKicadProjectPcbCopperBuilder.#uuid(element, index)
        ])
    }

    /**
     * Builds the id node of one shape.
     * @param {object} element Trace or copper pour.
     * @param {number} index Position in the row.
     * @returns {Array}
     */
    static #uuid(element, index) {
        const isTrace = element.type === 'pcb_trace'
        return [
            'uuid',
            Utils.uuid(
                (isTrace ? 'art:trace:' : 'art:pour:') +
                    Utils.text(
                        isTrace
                            ? element.pcb_trace_id
                            : element.pcb_copper_pour_id
                    ) +
                    ':' +
                    index
            )
        ]
    }
}
