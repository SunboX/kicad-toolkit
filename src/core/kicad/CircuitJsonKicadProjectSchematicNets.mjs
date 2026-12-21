// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectGroups as Groups } from './CircuitJsonKicadProjectGroups.mjs'
import { CircuitJsonKicadProjectSchematicExtent as Extent } from './CircuitJsonKicadProjectSchematicExtent.mjs'
import { CircuitJsonKicadProjectSchematicPowerSymbols as PowerSymbols } from './CircuitJsonKicadProjectSchematicPowerSymbols.mjs'
import { CircuitJsonKicadProjectSchematicSegment as Segment } from './CircuitJsonKicadProjectSchematicSegment.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Sorts the wires, pins, labels, and junctions of a sheet into the nets that
 * the source states.
 */
export class CircuitJsonKicadProjectSchematicNets {
    #context
    #wires
    #groups = new Groups()
    // Groups with a net of the source. Two of them never become one.
    #stated = new Set()
    #keysByPort = new Map()
    #keysByTrace = new Map()
    #rootsByPoint = new Map()
    #nets = new Map()

    /**
     * Prepares the nets of a document.
     * @param {object} context Export context.
     * @param {object[]} wires Wires of the sheet.
     */
    constructor(context, wires) {
        this.#context = context
        this.#wires = wires
        this.#readTraces()
        this.#joinPorts()
        this.#addWires()
    }

    /**
     * Lists the nets of a sheet.
     * @param {object} context Export context.
     * @param {object[]} wires Wires of the sheet.
     * @param {object[]} pins Placed pins.
     * @returns {{ name: string, wires: object[], pins: object[], labels: { element: object, text: string, point: { x: number, y: number }, symbolName: string, shapes: object[], drawnPoints: { x: number, y: number }[] }[], junctions: { x: number, y: number }[] }[]}
     */
    static list(context, wires, pins) {
        const nets = new CircuitJsonKicadProjectSchematicNets(context, wires)
        nets.#addPins(pins)
        nets.#addNames()
        nets.#addLabels()
        nets.#addJunctions()
        return [...nets.#nets.values()]
    }

    /**
     * Reads the nets and ports of all traces.
     * @returns {void}
     */
    #readTraces() {
        const { sourceNets, sourceTraces, elements } = this.#context
        for (const netId of sourceNets.keys()) this.#stated.add('net:' + netId)
        for (const [traceId, trace] of sourceTraces) {
            const key = 'trace:' + traceId
            for (const netId of trace.connected_source_net_ids || []) {
                this.#join('net:' + netId, key)
            }
            this.#addPorts(key, trace)
        }
        for (const [index, element] of elements.entries()) {
            if (element?.type !== 'schematic_trace') continue
            const key = 'drawn:' + index
            const traceId = Utils.text(element.source_trace_id)
            if (traceId) this.#join('trace:' + traceId, key)
            this.#addPorts(key, element)
            this.#keysByTrace.set(element, key)
        }
    }

    /**
     * Notes the ports of a trace.
     * @param {string} key Key of the trace.
     * @param {object} trace Source trace or schematic trace row.
     * @returns {void}
     */
    #addPorts(key, trace) {
        for (const portId of trace.connected_source_port_ids || []) {
            const id = Utils.text(portId)
            if (!this.#keysByPort.has(id)) this.#keysByPort.set(id, new Set())
            this.#keysByPort.get(id).add(key)
        }
    }

    /**
     * Joins the traces that meet at a port. One port may stand for several
     * pins on different nets, so stated nets stay apart.
     * @returns {void}
     */
    #joinPorts() {
        for (const keys of this.#keysByPort.values()) {
            const roots = this.#roots(keys)
            if (roots.filter((root) => this.#stated.has(root)).length > 1) {
                continue
            }
            for (const root of roots.slice(1)) this.#join(roots[0], root)
        }
    }

    /**
     * Joins two groups.
     * @param {string} first First key.
     * @param {string} second Second key.
     * @returns {void}
     */
    #join(first, second) {
        const isStated = this.#roots([first, second]).some((root) =>
            this.#stated.has(root)
        )
        this.#groups.join(first, second)
        if (isStated) this.#stated.add(this.#groups.find(first))
    }

    /**
     * Returns the distinct groups of some keys.
     * @param {Iterable<string>} keys Keys.
     * @returns {string[]}
     */
    #roots(keys) {
        return [...new Set([...keys].map((key) => this.#groups.find(key)))]
    }

    /**
     * Returns the net of a key, and creates it if needed.
     * @param {string} key Any key.
     * @returns {object}
     */
    #net(key) {
        const root = this.#groups.find(key)
        if (!this.#nets.has(root)) {
            this.#nets.set(root, {
                name: '',
                wires: [],
                pins: [],
                labels: [],
                junctions: []
            })
        }
        return this.#nets.get(root)
    }

    /**
     * Adds the wires. Lines that belong to no trace form a net where they
     * meet.
     * @returns {void}
     */
    #addWires() {
        const keys = this.#wires.map((wire) => {
            if (wire.trace) return this.#keysByTrace.get(wire.trace)
            const [start, end] = [wire.start, wire.end].map(
                (point) => 'at:' + Segment.pointKey(point)
            )
            this.#join(start, end)
            return start
        })
        for (const [index, wire] of this.#wires.entries()) {
            this.#net(keys[index]).wires.push(wire)
            for (const point of [wire.start, wire.end]) {
                this.#rootsByPoint.set(
                    Segment.pointKey(point),
                    this.#groups.find(keys[index])
                )
            }
        }
    }

    /**
     * Adds the pins. A document that names no ports at its traces connects a
     * pin where a wire touches it.
     * @param {object[]} pins Placed pins.
     * @returns {void}
     */
    #addPins(pins) {
        const namesPorts = this.#keysByPort.size > 0
        for (const pin of pins) {
            const roots = this.#roots(
                this.#keysByPort.get(pin.sourcePortId) || []
            )
            const touched =
                roots.length > 1 || !namesPorts
                    ? this.#rootAt(pin.point)
                    : undefined
            const root =
                roots.length && !roots.includes(touched) ? roots[0] : touched
            if (!root) continue
            this.#net(root).pins.push(pin)
            this.#rootsByPoint.set(Segment.pointKey(pin.point), root)
        }
    }

    /**
     * Returns the group of the wire or pin at a point.
     * @param {{ x: number, y: number }} point Point on the sheet.
     * @returns {string | undefined}
     */
    #rootAt(point) {
        const root = this.#rootsByPoint.get(Segment.pointKey(point))
        if (root) return root
        const wire = this.#wires.find((candidate) =>
            Segment.isInside(point, candidate)
        )
        return wire && this.#rootsByPoint.get(Segment.pointKey(wire.start))
    }

    /**
     * Names the nets after the source.
     * @returns {void}
     */
    #addNames() {
        for (const [netId, sourceNet] of this.#context.sourceNets) {
            const net = this.#nets.get(this.#groups.find('net:' + netId))
            if (!net || net.name) continue
            net.name = Utils.text(sourceNet.raw_name || sourceNet.name)
        }
    }

    /**
     * Adds the labels and the symbols that draw them.
     * @returns {void}
     */
    #addLabels() {
        const { elements } = this.#context
        const transform = SchematicTransform.forContext(this.#context)
        const drawings = PowerSymbols.drawings(elements)
        for (const [index, element] of elements.entries()) {
            if (element?.type !== 'schematic_net_label') continue
            const place = Utils.point(
                element.anchor_position || element.position || element
            )
            const text = Utils.text(element.text || element.name)
            if (!place || !text) continue
            const point = transform.pagePoint(place)
            const net =
                this.#netOfLabel(element, point, text) ||
                this.#net('label:' + index)
            const shapes =
                drawings.get(Utils.text(element.schematic_net_label_id)) || []
            net.labels.push({
                element,
                text,
                point,
                symbolName: PowerSymbols.symbolName(element),
                shapes,
                drawnPoints: shapes
                    .flatMap((shape) => Extent.points(shape))
                    .map((drawn) => transform.pagePoint(drawn))
            })
        }
    }

    /**
     * Finds the net of a label by what the label states, by what it touches,
     * or by its text.
     * @param {object} element Net label row.
     * @param {{ x: number, y: number }} point Place of the label.
     * @param {string} text Text of the label.
     * @returns {object | undefined}
     */
    #netOfLabel(element, point, text) {
        const stated = [
            ['net:', element.source_net_id],
            ['trace:', element.source_trace_id]
        ]
            .filter(([, id]) => Utils.text(id))
            .map(([prefix, id]) =>
                this.#nets.get(this.#groups.find(prefix + id))
            )
            .find(Boolean)
        return (
            stated ||
            this.#nets.get(this.#rootAt(point)) ||
            [...this.#nets.values()].find((net) => net.name === text)
        )
    }

    /**
     * Adds the junctions that the traces state.
     * @returns {void}
     */
    #addJunctions() {
        const transform = SchematicTransform.forContext(this.#context)
        for (const [trace, key] of this.#keysByTrace) {
            for (const junction of trace.junctions || []) {
                const point = Utils.point(junction)
                if (!point) continue
                this.#net(key).junctions.push(transform.pagePoint(point))
            }
        }
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicNets.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicNets)
