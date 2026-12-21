// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectGroups as Groups } from './CircuitJsonKicadProjectGroups.mjs'
import { CircuitJsonKicadProjectSchematicSegment as Segment } from './CircuitJsonKicadProjectSchematicSegment.mjs'

const WIRE_ENDS_AT_A_JUNCTION = 3
const OPPOSITES = Object.freeze({
    left: 'right',
    right: 'left',
    up: 'down',
    down: 'up'
})

/**
 * Finds out how the wires, pins, and labels of a net meet on the sheet. KiCad
 * connects what touches and what carries the same name. It does not know the
 * nets of the source, so parts of a net that do neither need a name.
 */
export class CircuitJsonKicadProjectSchematicContacts {
    /**
     * Resolves the labels, the junctions, and the missing names of all nets.
     * @param {object[]} nets Nets of the sheet.
     * @returns {{ labels: object[], names: object[], junctions: { x: number, y: number }[] }} Labels with the point they connect and the directions that are taken there, names with the point they connect, and junctions that no row states.
     */
    static resolve(nets) {
        const owners = new Map()
        for (const net of nets) {
            for (const name of [
                net.name,
                ...net.labels.map(({ text }) => text)
            ]) {
                if (name && !owners.has(name)) owners.set(name, net)
            }
        }
        const labels = []
        const names = []
        const junctions = []
        for (const [index, net] of nets.entries()) {
            const contacts =
                CircuitJsonKicadProjectSchematicContacts.#contacts(net)
            const islands = CircuitJsonKicadProjectSchematicContacts.#islands(
                net,
                contacts.groups
            )
            junctions.push(...contacts.junctions)
            labels.push(
                ...net.labels.map((label) =>
                    CircuitJsonKicadProjectSchematicContacts.#placed(
                        net,
                        label,
                        contacts.groups,
                        islands
                    )
                )
            )
            names.push(
                ...CircuitJsonKicadProjectSchematicContacts.#missingNames(
                    net,
                    islands,
                    CircuitJsonKicadProjectSchematicContacts.#ownName(
                        net,
                        index,
                        owners
                    )
                )
            )
        }
        return { labels, names, junctions }
    }

    /**
     * Joins everything in a net that touches. A wire that ends on another one
     * and a pin on a wire, also the one of a power symbol, connect in KiCad
     * only at a junction.
     * @param {object} net Net of the sheet.
     * @returns {{ groups: Groups, junctions: { x: number, y: number }[] }}
     */
    static #contacts(net) {
        const groups = new Groups()
        const ends = new Map()
        for (const [index, wire] of net.wires.entries()) {
            for (const point of [wire.start, wire.end]) {
                const key = Segment.pointKey(point)
                groups.join('wire:' + index, key)
                ends.set(key, { point, count: (ends.get(key)?.count || 0) + 1 })
            }
        }
        const joinInside = (point) => {
            let isInside = false
            for (const [index, wire] of net.wires.entries()) {
                if (!Segment.isInside(point, wire)) continue
                groups.join('wire:' + index, Segment.pointKey(point))
                isInside = true
            }
            return isInside
        }
        const stated = new Set(
            net.junctions.map((point) => Segment.pointKey(point))
        )
        const junctions = new Map()
        for (const point of net.junctions) joinInside(point)
        for (const { point, count } of [
            ...ends.values(),
            ...net.pins.map((pin) => ({ point: pin.point, count: 0 }))
        ]) {
            const key = Segment.pointKey(point)
            const isMeeting =
                joinInside(point) || count >= WIRE_ENDS_AT_A_JUNCTION
            if (isMeeting && !stated.has(key)) junctions.set(key, point)
        }
        for (const { point, symbolName, drawnPoints } of net.labels) {
            // The text of a drawn symbol connects nothing.
            if (drawnPoints.length) continue
            const key = Segment.pointKey(point)
            const isOnWire = joinInside(point)
            if (isOnWire && symbolName && !stated.has(key)) {
                junctions.set(key, point)
            }
        }
        return { groups, junctions: [...junctions.values()] }
    }

    /**
     * Lists the parts of a net that are connected on the sheet.
     * @param {object} net Net of the sheet.
     * @param {Groups} groups Points and wires that touch.
     * @returns {Map<string, { points: { x: number, y: number }[], pins: object[], texts: Set<string> }>}
     */
    static #islands(net, groups) {
        const islands = new Map()
        const island = (key) => {
            const root = groups.find(key)
            if (!islands.has(root)) {
                islands.set(root, { points: [], pins: [], texts: new Set() })
            }
            return islands.get(root)
        }
        for (const [index, wire] of net.wires.entries()) {
            island('wire:' + index).points.push(wire.start, wire.end)
        }
        for (const pin of net.pins) {
            const { points, pins } = island(Segment.pointKey(pin.point))
            points.push(pin.point)
            pins.push(pin)
        }
        return islands
    }

    /**
     * Finds the point that a label connects. A label beside its net names the
     * nearest end of a wire or pin. A symbol with a drawing of its own names
     * the end that is nearest to its drawing, wherever its text stands.
     * @param {object} net Net of the sheet.
     * @param {object} label Label of the net.
     * @param {Groups} groups Points and wires that touch.
     * @param {Map<string, object>} islands Connected parts of the net.
     * @returns {object}
     */
    static #placed(net, label, groups, islands) {
        const isDrawn = label.drawnPoints.length > 0
        const touched = islands.get(groups.find(Segment.pointKey(label.point)))
        if (touched && !isDrawn) {
            touched.texts.add(label.text)
            return {
                ...label,
                connection: label.point,
                taken: CircuitJsonKicadProjectSchematicContacts.#taken(
                    net,
                    label.point
                )
            }
        }
        const sources = isDrawn ? label.drawnPoints : [label.point]
        let nearest = null
        for (const island of islands.values()) {
            for (const point of island.points) {
                const distance = Math.min(
                    ...sources.map((source) => Segment.distance(source, point))
                )
                if (nearest && nearest.distance <= distance) continue
                nearest = { distance, point, island }
            }
        }
        nearest?.island.texts.add(label.text)
        return {
            ...label,
            connection: nearest?.point || label.drawnPoints[0] || null,
            taken: []
        }
    }

    /**
     * Lists the directions in which wires and symbols leave a point.
     * @param {object} net Net of the sheet.
     * @param {{ x: number, y: number }} point Point on the sheet.
     * @returns {string[]}
     */
    static #taken(net, point) {
        const key = Segment.pointKey(point)
        return [
            ...net.wires.flatMap(({ start, end }) => {
                if (Segment.pointKey(start) === key) {
                    return [Segment.direction(start, end)]
                }
                if (Segment.pointKey(end) === key) {
                    return [Segment.direction(end, start)]
                }
                return Segment.isInside(point, { start, end })
                    ? [
                          Segment.direction(point, start),
                          Segment.direction(point, end)
                      ]
                    : []
            }),
            ...net.pins
                .filter((pin) => Segment.pointKey(pin.point) === key)
                .map((pin) => OPPOSITES[pin.direction])
        ]
    }

    /**
     * Lists the names that parts of a net need because neither a wire nor a
     * label connects them.
     * @param {object} net Net of the sheet.
     * @param {Map<string, object>} islands Connected parts of the net.
     * @param {string} name Name of the net.
     * @returns {{ name: string, connection: { x: number, y: number } }[]}
     */
    static #missingNames(net, islands, name) {
        const groups = new Groups()
        const connected = [...islands.values()].filter(
            ({ pins }) => pins.length
        )
        for (const [index, { texts, pins }] of connected.entries()) {
            for (const key of [
                ...[...texts].map((text) => 'text:' + text),
                ...pins
                    .filter(({ sourcePortId }) => sourcePortId)
                    .map(({ sourcePortId }) => 'port:' + sourcePortId)
            ]) {
                groups.join(key, 'island:' + index)
            }
        }
        const parts = new Map(
            connected.map(({ pins }, index) => [
                groups.find('island:' + index),
                pins[0].point
            ])
        )
        if (parts.size < 2) return []
        const named = groups.find('text:' + name)
        return [...parts]
            .filter(([root]) => root !== named)
            .map(([, connection]) => ({ name, connection }))
    }

    /**
     * Returns a name that no other net uses.
     * @param {object} net Net of the sheet.
     * @param {number} index Position of the net.
     * @param {Map<string, object>} owners First net of every name.
     * @returns {string}
     */
    static #ownName(net, index, owners) {
        const candidates = [net.name, ...net.labels.map(({ text }) => text)]
        const own = candidates.find((name) => name && owners.get(name) === net)
        if (own) return own
        const base = (candidates.find(Boolean) || 'Net') + '_'
        let number = index + 1
        while (owners.has(base + number)) number += 1
        owners.set(base + number, net)
        return base + number
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicContacts.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicContacts)
