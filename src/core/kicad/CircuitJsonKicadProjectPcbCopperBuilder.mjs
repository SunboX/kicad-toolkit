// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbLayers as Layers } from './CircuitJsonKicadProjectPcbLayers.mjs'
import { CircuitJsonKicadProjectPcbNetResolver as NetResolver } from './CircuitJsonKicadProjectPcbNetResolver.mjs'
import { CircuitJsonKicadProjectPcbRows as PcbRows } from './CircuitJsonKicadProjectPcbRows.mjs'
import { CircuitJsonKicadProjectPcbShapeBuilder as ShapeBuilder } from './CircuitJsonKicadProjectPcbShapeBuilder.mjs'
import { CircuitJsonKicadProjectPcbSlitOutline as SlitOutline } from './CircuitJsonKicadProjectPcbSlitOutline.mjs'
import { CircuitJsonKicadProjectPcbZoneBuilder as ZoneBuilder } from './CircuitJsonKicadProjectPcbZoneBuilder.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Tells who draws shapes: the kind of their nodes, the conversion of board
 * points into the frame of the owner, and the nodes for a net.
 * @typedef {{ prefix: 'fp' | 'gr', place: (point: { x: number, y: number }) => { x: number, y: number }, net: Array[] }} ShapeFrame
 */

/** Kinds of nodes that draw a shape on a board. */
const BOARD_SHAPES = /^(?:gr_|(?:table|dimension|barcode|target)$)/u

/** Kinds of nodes that draw a shape on a footprint. */
const PART_SHAPES = /^(?:fp_|(?:dimension|barcode|target)$)/u

/**
 * Builds the shapes that boards and footprints draw on copper from their traces
 * and copper pours.
 */
export class CircuitJsonKicadProjectPcbCopperBuilder {
    /**
     * Returns whether a row is drawn copper on a board. Any trace is a track
     * there, unless it comes from a drawing of the board or of a footprint. The
     * latter has no net.
     * @param {object} context Export context.
     * @param {object} element PCB row.
     * @returns {boolean}
     */
    static isDrawn(context, element) {
        if (!Utils.text(element?.pcb_component_id)) {
            return CircuitJsonKicadProjectPcbCopperBuilder.#isBoardShape(
                element
            )
        }
        if (element.type === 'pcb_trace') {
            return (
                PART_SHAPES.test(Utils.text(element.source_type)) &&
                !NetResolver.netName(context, element)
            )
        }
        return (
            element.type === 'pcb_copper_pour' &&
            Boolean(CircuitJsonKicadProjectPcbCopperBuilder.#area(element))
        )
    }

    /**
     * Returns whether a board or a footprint has a track or a drawn shape
     * without solder mask, which only files of KiCad 9 can state.
     * @param {object} context Export context.
     * @param {object} [row] Component row of a library, or none for the board.
     * @returns {boolean}
     */
    static isExposed(context, row) {
        const elements = row
            ? PcbRows.owned(context, row).map(({ element }) => element)
            : context.elements
        return elements.some(
            (element) =>
                Layers.isExposed(element) &&
                (element.type === 'pcb_trace' ||
                    (element.type === 'pcb_copper_pour' &&
                        (Boolean(row) ||
                            CircuitJsonKicadProjectPcbCopperBuilder.isDrawn(
                                context,
                                element
                            ))))
        )
    }

    /**
     * Returns whether a row is a shape that the board itself draws on copper.
     * @param {object} element PCB row.
     * @returns {boolean}
     */
    static #isBoardShape(element) {
        return (
            ['pcb_trace', 'pcb_copper_pour'].includes(element?.type) &&
            !Utils.text(element.pcb_component_id) &&
            BOARD_SHAPES.test(Utils.text(element.source_type))
        )
    }

    /**
     * Builds the shapes that the board itself draws on copper.
     * @param {object} context Export context.
     * @param {(trace: object) => Array[]} segments Builder of the segments of a trace.
     * @returns {Array[]}
     */
    static boardNodes(context, segments) {
        return context.elements
            .filter((element) =>
                CircuitJsonKicadProjectPcbCopperBuilder.#isBoardShape(element)
            )
            .flatMap((element) => {
                const net = context.netMap.get(
                    NetResolver.netName(context, element)
                )
                return CircuitJsonKicadProjectPcbCopperBuilder.#rowNodes(
                    element,
                    {
                        prefix: 'gr',
                        place: ({ x, y }) => ({ x, y: -y }),
                        net: net ? [['net', net]] : []
                    },
                    segments
                )
            })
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
        const frame = {
            prefix: 'fp',
            place: (point) => PcbRows.localPoint(row.pcbComponent || {}, point),
            net: []
        }

        return PcbRows.owned(context, row)
            .filter(
                ({ element }) =>
                    ['pcb_trace', 'pcb_copper_pour'].includes(element.type) &&
                    (isLibrary ||
                        CircuitJsonKicadProjectPcbCopperBuilder.isDrawn(
                            context,
                            element
                        ))
            )
            .flatMap(({ element }) =>
                CircuitJsonKicadProjectPcbCopperBuilder.#rowNodes(
                    element,
                    frame,
                    segments
                )
            )
    }

    /**
     * Builds the nodes of one row.
     * @param {object} element Trace or copper pour.
     * @param {ShapeFrame} frame Owner of the shapes.
     * @param {(trace: object) => Array[]} segments Builder of the segments of a trace.
     * @returns {Array[]}
     */
    static #rowNodes(element, frame, segments) {
        if (element.type === 'pcb_copper_pour') {
            const area = CircuitJsonKicadProjectPcbCopperBuilder.#area(element)
            return area
                ? [
                      CircuitJsonKicadProjectPcbCopperBuilder.#shape(
                          area,
                          frame,
                          0
                      )
                  ]
                : []
        }
        const shape =
            element.shape &&
            CircuitJsonKicadProjectPcbCopperBuilder.#shape(
                element,
                frame,
                Utils.number(
                    element.stroke_width ?? element.route?.[0]?.width,
                    0.25
                )
            )
        return shape
            ? [shape]
            : CircuitJsonKicadProjectPcbCopperBuilder.#lines(
                  element,
                  frame,
                  segments(element)
              )
    }

    /**
     * Describes a copper pour as one filled shape.
     * @param {object} element Copper pour.
     * @returns {object | null} Row, or nothing for a zone with holes.
     */
    static #area(element) {
        const { outer, inner } = ZoneBuilder.rings(element)
        const isDrawn = PART_SHAPES.test(Utils.text(element.source_type))
        return outer.length > 2 && (isDrawn || !inner.length)
            ? {
                  ...element,
                  shape: 'polygon',
                  points: SlitOutline.points(outer, inner),
                  fill: true
              }
            : null
    }

    /**
     * Builds the node of one shape.
     * @param {object} element Trace or copper pour that states a shape.
     * @param {ShapeFrame} frame Owner of the shape.
     * @param {number} width Width of its line.
     * @returns {Array | null} Node, or nothing for a row without a shape.
     */
    static #shape(element, { prefix, place, net }, width) {
        return ShapeBuilder.node(element, {
            prefix,
            place,
            tail: [
                ['stroke', ['width', width], ['type', 'solid']],
                ...Layers.copperNodes(
                    Layers.exact(
                        element.layer ?? element.route?.[0]?.layer,
                        element.source_layer ?? element.route?.[0]?.source_layer
                    ),
                    element
                ),
                ...net,
                CircuitJsonKicadProjectPcbCopperBuilder.#uuid(element, 0)
            ]
        })
    }

    /**
     * Builds the segments of a trace as lines.
     * @param {object} element Trace.
     * @param {ShapeFrame} frame Owner of the lines.
     * @param {Array[]} segments Segment nodes in places of the board.
     * @returns {Array[]}
     */
    static #lines(element, { prefix, place, net }, segments) {
        const placed = ([name, x, y]) => {
            const point = place({ x, y: -y })
            return [name, point.x, point.y]
        }
        return segments.map(([, start, end, width, ...tail], index) => [
            prefix + '_line',
            placed(start),
            placed(end),
            ['stroke', width, ['type', 'solid']],
            // The net and the id of a drawn line are its own.
            ...tail.filter(([name]) => !['net', 'uuid'].includes(name)),
            ...net,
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
