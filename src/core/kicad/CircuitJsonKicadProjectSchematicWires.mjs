// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicSegment as Segment } from './CircuitJsonKicadProjectSchematicSegment.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

// A wire that ends this close to a pin is meant to end at it.
const TOUCHING_REACH_MM = 0.01
// The pins of a stand-in are not where the source has them.
const STAND_IN_REACH_MM = 10.16

const DRAWING_ROLES = new Set([
    'annotation',
    'decoration',
    'divider',
    'graphic',
    'page_graphic',
    'section'
])

/**
 * Collects the wires of a schematic in the coordinates of its KiCad page.
 */
export class CircuitJsonKicadProjectSchematicWires {
    /**
     * Lists all wires as straight lines.
     * @param {object} context Export context.
     * @param {{ sourcePortId: string, point: { x: number, y: number }, isStandIn: boolean }[]} pins Placed pins.
     * @returns {{ id: string, trace: object | null, start: { x: number, y: number }, end: { x: number, y: number }, width: number }[]} Wires with their schematic trace rows.
     */
    static list(context, pins) {
        const transform = SchematicTransform.forContext(context)
        const lines = context.elements.filter(
            (element) =>
                element?.type === 'schematic_line' &&
                CircuitJsonKicadProjectSchematicWires.#isOnSheet(element)
        )
        const traces = context.elements.filter(
            (element) => element?.type === 'schematic_trace'
        )
        if (!traces.length) {
            return lines
                .filter(
                    (line) =>
                        !CircuitJsonKicadProjectSchematicWires.#isMarkedAsDrawing(
                            line
                        )
                )
                .flatMap((line, index) =>
                    CircuitJsonKicadProjectSchematicWires.#segments(
                        transform,
                        [line],
                        Utils.text(line.schematic_line_id, 'line_' + index),
                        null
                    )
                )
        }

        const pinsByPort = new Map()
        for (const pin of pins) {
            if (!pinsByPort.has(pin.sourcePortId)) {
                pinsByPort.set(pin.sourcePortId, [])
            }
            pinsByPort.get(pin.sourcePortId).push(pin)
        }
        const drawn = traces.map((trace, index) =>
            CircuitJsonKicadProjectSchematicWires.#segments(
                transform,
                trace.edges?.length ? trace.edges : [trace],
                Utils.text(
                    trace.schematic_trace_id,
                    'schematic_trace_' + index
                ),
                trace
            )
        )
        const shared =
            CircuitJsonKicadProjectSchematicWires.#sharedPoints(drawn)
        const wires = drawn.flatMap((segments, index) =>
            CircuitJsonKicadProjectSchematicWires.#attached(
                segments,
                CircuitJsonKicadProjectSchematicWires.sourcePortIds(
                    context,
                    traces[index]
                ).flatMap((portId) => pinsByPort.get(portId) || []),
                shared
            )
        )
        return CircuitJsonKicadProjectSchematicWires.#withWidths(
            transform,
            wires,
            lines
        )
    }

    /**
     * Lists the lines of the sheet that are only drawn. Traces hold the wires
     * of a document, so a line beside them connects nothing. A document
     * without any trace has its wires as lines.
     * @param {object} context Export context.
     * @returns {object[]} Rows of lines.
     */
    static drawnLines(context) {
        const lines = context.elements.filter(
            (element) =>
                element?.type === 'schematic_line' &&
                CircuitJsonKicadProjectSchematicWires.#isOnSheet(element)
        )
        const traces = context.elements.filter(
            (element) => element?.type === 'schematic_trace'
        )
        if (!traces.length) {
            return lines.filter((line) =>
                CircuitJsonKicadProjectSchematicWires.#isMarkedAsDrawing(line)
            )
        }
        const wired = new Set(
            traces
                .flatMap((trace) =>
                    Array.isArray(trace.edges) ? trace.edges : [trace]
                )
                .map((edge) => Segment.ends(edge))
                .filter(Boolean)
                .map((segment) => Segment.key(segment))
        )
        return lines.filter((line) => {
            const segment = Segment.ends(line)
            return segment && !wired.has(Segment.key(segment))
        })
    }

    /**
     * Resolves the source ports that a schematic trace connects.
     * @param {object} context Export context.
     * @param {object} trace Schematic trace row.
     * @returns {string[]}
     */
    static sourcePortIds(context, trace) {
        const sourceTrace = context.sourceTraces.get(
            Utils.text(trace.source_trace_id)
        )
        return [
            ...new Set(
                [trace, sourceTrace]
                    .flatMap((row) =>
                        Array.isArray(row?.connected_source_port_ids)
                            ? row.connected_source_port_ids
                            : []
                    )
                    .map((portId) => Utils.text(portId))
                    .filter(Boolean)
            )
        ]
    }

    /**
     * Builds the KiCad node of one wire.
     * @param {{ id: string, start: { x: number, y: number }, end: { x: number, y: number }, width: number }} wire Wire of the sheet.
     * @returns {Array}
     */
    static node(wire) {
        return [
            'wire',
            [
                'pts',
                ['xy', wire.start.x, wire.start.y],
                ['xy', wire.end.x, wire.end.y]
            ],
            ['stroke', ['width', wire.width], ['type', 'default']],
            ['uuid', Utils.uuid('wire:' + wire.id)]
        ]
    }

    /**
     * Builds the wires of the edges of one row.
     * @param {object} transform Schematic transform.
     * @param {object[]} edges Edges, or the row itself.
     * @param {string} id Id of the row.
     * @param {object | null} trace Schematic trace row.
     * @returns {object[]}
     */
    static #segments(transform, edges, id, trace) {
        return edges.flatMap((edge, index) => {
            const ends = Segment.ends(edge)
            if (!ends) return []
            const start = transform.pagePoint(ends.start)
            const end = transform.pagePoint(ends.end)
            if (Segment.pointKey(start) === Segment.pointKey(end)) return []
            return [
                {
                    id: trace?.edges?.length ? id + ':' + index : id,
                    trace,
                    start,
                    end,
                    width: transform.length(
                        edge.width ??
                            edge.stroke_width ??
                            trace?.width ??
                            trace?.stroke_width
                    )
                }
            ]
        })
    }

    /**
     * Finds the points where the wires of several traces end.
     * @param {object[][]} drawn Wires of every trace.
     * @returns {Set<string>} Keys of the points.
     */
    static #sharedPoints(drawn) {
        const seen = new Set()
        const shared = new Set()
        for (const wires of drawn) {
            const points = new Set(
                wires.flatMap(({ start, end }) => [
                    Segment.pointKey(start),
                    Segment.pointKey(end)
                ])
            )
            for (const point of points) {
                if (seen.has(point)) shared.add(point)
                seen.add(point)
            }
        }
        return shared
    }

    /**
     * Leads the loose ends of a trace to the pins it connects.
     * @param {object[]} wires Wires of one trace.
     * @param {{ point: { x: number, y: number }, isStandIn: boolean }[]} pins Pins that the trace connects.
     * @param {Set<string>} shared Keys of points where several traces end.
     * @returns {object[]}
     */
    static #attached(wires, pins, shared) {
        if (!pins.length) return wires
        const isLoose = (point, own) =>
            wires.every(
                (wire) =>
                    wire === own ||
                    (Segment.pointKey(wire.start) !== Segment.pointKey(point) &&
                        Segment.pointKey(wire.end) !==
                            Segment.pointKey(point) &&
                        !Segment.isInside(point, wire))
            )
        return wires.flatMap((wire) => {
            const [startPin, endPin] = [wire.start, wire.end].map((point) =>
                isLoose(point, wire)
                    ? CircuitJsonKicadProjectSchematicWires.#pinAt(point, pins)
                    : null
            )
            const points = [
                ...CircuitJsonKicadProjectSchematicWires.#lead(
                    wire.end,
                    wire.start,
                    startPin,
                    shared
                ).toReversed(),
                ...CircuitJsonKicadProjectSchematicWires.#lead(
                    wire.start,
                    wire.end,
                    endPin,
                    shared
                )
            ]
            return points.slice(1).flatMap((point, index) =>
                Segment.pointKey(point) === Segment.pointKey(points[index])
                    ? []
                    : [
                          {
                              ...wire,
                              id: wire.id + (index ? ':' + index : ''),
                              start: points[index],
                              end: point
                          }
                      ]
            )
        })
    }

    /**
     * Finds the pin that a loose end belongs to.
     * @param {{ x: number, y: number }} point Loose end.
     * @param {{ point: { x: number, y: number }, isStandIn: boolean }[]} pins Pins that the trace connects.
     * @returns {{ x: number, y: number } | null} Place of the pin.
     */
    static #pinAt(point, pins) {
        let nearest = null
        for (const pin of pins) {
            const distance = Segment.distance(point, pin.point)
            const reach = pin.isStandIn ? STAND_IN_REACH_MM : TOUCHING_REACH_MM
            if (distance > reach) continue
            if (!nearest || distance < nearest.distance) {
                nearest = { distance, point: pin.point }
            }
        }
        return nearest?.point || null
    }

    /**
     * Leads the end of a wire to its pin. A pin straight ahead takes the end
     * itself. Any other one gets a connection at right angles, because the wire
     * keeps its direction. That connection leaves out an end that other traces
     * use too, or it would connect them.
     * @param {{ x: number, y: number }} from Other end of the wire.
     * @param {{ x: number, y: number }} end End of the wire.
     * @param {{ x: number, y: number } | null} pin Place of the pin.
     * @param {Set<string>} shared Keys of points where several traces end.
     * @returns {{ x: number, y: number }[]} Points from the end to the pin.
     */
    static #lead(from, end, pin, shared) {
        if (!pin) return [end]
        const isAhead =
            (from.y === end.y && pin.y === end.y) ||
            (from.x === end.x && pin.x === end.x)
        if (isAhead || Segment.distance(end, pin) <= TOUCHING_REACH_MM) {
            return [pin]
        }
        return shared.has(Segment.pointKey(end))
            ? [{ x: from.x, y: pin.y }, pin]
            : [end, { x: end.x, y: pin.y }, pin]
    }

    /**
     * Gives wires without a width the one of the line that draws them.
     * @param {object} transform Schematic transform.
     * @param {object[]} wires Wires of the sheet.
     * @param {object[]} lines Rows of lines on the sheet.
     * @returns {object[]}
     */
    static #withWidths(transform, wires, lines) {
        const widths = new Map(
            lines.flatMap((line) =>
                CircuitJsonKicadProjectSchematicWires.#segments(
                    transform,
                    [line],
                    '',
                    null
                ).map((segment) => [Segment.key(segment), segment.width])
            )
        )
        return wires.map((wire) => ({
            ...wire,
            width: wire.width || widths.get(Segment.key(wire)) || 0
        }))
    }

    /**
     * Tells whether a row belongs to the sheet and not to a symbol.
     * @param {object} element CircuitJSON row.
     * @returns {boolean}
     */
    static #isOnSheet(element) {
        return (
            !Utils.text(element.schematic_component_id) &&
            !Utils.text(element.schematic_symbol_id)
        )
    }

    /**
     * Tells whether a row states that it connects nothing.
     * @param {object} element CircuitJSON row.
     * @returns {boolean}
     */
    static #isMarkedAsDrawing(element) {
        if (
            element.is_page_graphic === true ||
            element.isPageGraphic === true ||
            element.is_graphic === true ||
            element.isGraphic === true ||
            element.is_decoration === true ||
            element.isDecoration === true ||
            element.is_electrical === false ||
            element.isElectrical === false
        ) {
            return true
        }
        if (
            Utils.text(element.schematic_net_label_id) ||
            Utils.text(element.schematic_section_id) ||
            Utils.text(element.section_id) ||
            Utils.text(element.sectionId)
        ) {
            return true
        }
        return DRAWING_ROLES.has(
            Utils.text(
                element.role ||
                    element.purpose ||
                    element.kind ||
                    element.graphic_kind ||
                    element.graphicKind
            ).toLowerCase()
        )
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicWires.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicWires)
