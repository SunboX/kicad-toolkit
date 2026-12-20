// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSchematicConnectionSets } from './KicadSchematicConnectionSets.mjs'

const LINE_TOLERANCE = 0.01
const UNNAMED_PIN = '~'

/**
 * Which of several names a net takes, the strongest kind first. This is the
 * order that KiCad documents for its net names.
 */
const NAME_KINDS = Object.freeze(['global', 'power', 'local', 'hierarchical'])

/**
 * Builds schematic net rows from parsed KiCad schematic primitives.
 */
export class KicadSchematicNetBuilder {
    /**
     * Builds schematic nets for one sheet. Wires, pins, labels, and sheet
     * pins connect where they meet, and everything on the sheet that carries
     * the same net name connects as well.
     * @param {object} schematic Schematic primitive collection.
     * @returns {{ nets: object[], diagnostics: object[] }}
     */
    static build(schematic) {
        const items = KicadSchematicNetBuilder.#items(schematic)
        const sets = new KicadSchematicConnectionSets(items.length)

        KicadSchematicNetBuilder.#joinPlaces(items, sets)
        const junctions = KicadSchematicNetBuilder.#joinWires(
            items,
            sets,
            schematic.junctions || []
        )
        const numbers = KicadSchematicNetBuilder.#wireNumbers(items, sets)
        KicadSchematicNetBuilder.#joinNames(items, sets)

        const groups = new Map()
        for (const [index, item] of items.entries()) {
            const root = sets.find(index)
            if (!groups.has(root)) groups.set(root, [])
            groups.get(root).push(item)
        }

        const nets = []
        for (const [root, group] of groups) {
            if (!KicadSchematicNetBuilder.#isNet(group)) continue
            const name = KicadSchematicNetBuilder.#netName(group)
            if (!name && !numbers.has(root)) numbers.set(root, numbers.size)
            nets.push(
                KicadSchematicNetBuilder.#net(
                    name || 'UnknownNet' + numbers.get(root),
                    group,
                    junctions
                        .filter(({ wire }) => sets.find(wire) === root)
                        .map(({ junction }) => junction)
                )
            )
        }

        return { nets, diagnostics: [] }
    }

    /**
     * Lists everything on a sheet that can connect. Wires come first, so that
     * nets keep the order in which their wires are drawn.
     * @param {object} schematic Schematic primitive collection.
     * @returns {{ kind: string, row: object, places: object[], name?: string, nameKind?: string, apart?: boolean }[]}
     */
    static #items(schematic) {
        const wires = (schematic.lines || []).filter(
            (line) =>
                line.sourceType === 'wire' &&
                !line.ownerIndex &&
                line.isBus !== true
        )
        const symbolValues = KicadSchematicNetBuilder.#powerSymbolValues(
            schematic.components || [],
            schematic.texts || []
        )

        return [
            ...wires.map((row) => ({
                kind: 'segments',
                row,
                places: [
                    { x: row.x1, y: row.y1 },
                    { x: row.x2, y: row.y2 }
                ]
            })),
            ...(schematic.texts || []).flatMap((row) =>
                KicadSchematicNetBuilder.#labelItems(row)
            ),
            ...(schematic.pins || []).map((row) =>
                KicadSchematicNetBuilder.#pinItem(
                    row,
                    symbolValues,
                    schematic.crosses || []
                )
            ),
            ...(schematic.sheetEntries || []).map((row) => ({
                kind: 'sheetEntries',
                row,
                places: [row]
            }))
        ]
    }

    /**
     * Returns the net label of a text row. The value of a power symbol names
     * the net on the pin of the symbol, not at the place of the text.
     * @param {object} row Schematic text row.
     * @returns {object[]} One item, or none for a text that names no net.
     */
    static #labelItems(row) {
        if (!row?.text) return []
        if (row.recordType === '25') {
            return [
                {
                    kind: 'labels',
                    row,
                    places: [row],
                    name: row.text,
                    nameKind: NAME_KINDS.includes(row.labelKind)
                        ? row.labelKind
                        : 'local'
                }
            ]
        }
        if (!KicadSchematicNetBuilder.#isPowerValue(row) || row.powerFlag) {
            return []
        }

        return [
            {
                kind: 'labels',
                row,
                places: [],
                name: row.text,
                nameKind: 'power'
            }
        ]
    }

    /**
     * Returns the connection of one pin. Power symbols name their net with
     * their value, and hidden power input pins of parts with their own name.
     * @param {object} row Pin row.
     * @param {Map<string, string>} symbolValues Power symbol values by owner.
     * @param {object[]} crosses No-connect markers.
     * @returns {object}
     */
    static #pinItem(row, symbolValues, crosses) {
        const place = KicadSchematicNetBuilder.#pinConnectionPoint(row)
        const isPowerSymbol = row.symbolKind === 'power'
        const item = {
            kind: isPowerSymbol ? 'powerPorts' : 'pins',
            row,
            places: [place],
            apart:
                row.electricalType === 'no_connect' ||
                crosses.some((cross) =>
                    KicadSchematicConnectionSets.samePlace(cross, place)
                )
        }
        if (
            row.electricalType !== 'power_in' ||
            (!isPowerSymbol && row.visible !== false)
        ) {
            return item
        }

        const name = isPowerSymbol
            ? symbolValues.get(String(row.ownerIndex || ''))
            : row.name
        if (!name || name === UNNAMED_PIN) return item

        return { ...item, name, nameKind: 'power' }
    }

    /**
     * Reads the values of the power symbols. A hidden value is not among the
     * texts of a sheet, but it names the net all the same.
     * @param {object[]} components Placed symbols.
     * @param {object[]} texts Schematic text rows.
     * @returns {Map<string, string>} Values by symbol owner.
     */
    static #powerSymbolValues(components, texts) {
        return new Map(
            [
                ...texts
                    .filter((text) =>
                        KicadSchematicNetBuilder.#isPowerValue(text)
                    )
                    .map((text) => [text.ownerIndex, text.text]),
                ...components
                    .filter((component) => component.symbolKind === 'power')
                    .map((component) => [component.ownerIndex, component.value])
            ].map(([owner, value]) => [
                String(owner || ''),
                String(value || '')
            ])
        )
    }

    /**
     * Checks whether a text row shows the value of a power symbol.
     * @param {object} row Schematic text row.
     * @returns {boolean}
     */
    static #isPowerValue(row) {
        return row?.symbolKind === 'power' && row.propertyName === 'Value'
    }

    /**
     * Connects the items that meet at one place. Pins on top of each other
     * stay apart when they are marked as not connected.
     * @param {object[]} items Connectable items.
     * @param {KicadSchematicConnectionSets} sets Connected items.
     * @returns {void}
     */
    static #joinPlaces(items, sets) {
        for (const [index, item] of items.entries()) {
            for (const place of item.places) {
                for (const other of sets.meet(place, index)) {
                    if (
                        KicadSchematicNetBuilder.#stayApart(item, items[other])
                    ) {
                        continue
                    }
                    sets.join(other, index)
                }
            }
        }
    }

    /**
     * Checks whether two items that meet are pins on top of each other, of
     * which at least one is marked as not connected.
     * @param {object} left First item.
     * @param {object} right Second item.
     * @returns {boolean}
     */
    static #stayApart(left, right) {
        const bothPins = [left, right].every(({ kind }) =>
            ['pins', 'powerPorts'].includes(kind)
        )
        return bothPins && Boolean(left.apart || right.apart)
    }

    /**
     * Connects wires with everything that lies on them and, at a junction,
     * with each other.
     * @param {object[]} items Connectable items.
     * @param {KicadSchematicConnectionSets} sets Connected items.
     * @param {object[]} junctions Junctions.
     * @returns {{ junction: object, wire: number }[]} Junctions on a wire.
     */
    static #joinWires(items, sets, junctions) {
        const wires = items.flatMap((item, index) =>
            item.kind === 'segments' ? [index] : []
        )

        for (const [index, item] of items.entries()) {
            if (item.kind === 'segments') continue
            for (const place of item.places) {
                for (const wire of wires) {
                    if (
                        KicadSchematicNetBuilder.#lineContainsPoint(
                            items[wire].row,
                            place
                        )
                    ) {
                        sets.join(wire, index)
                    }
                }
            }
        }

        return junctions.flatMap((junction) => {
            const [first, ...others] = wires.filter((wire) =>
                KicadSchematicNetBuilder.#lineContainsPoint(
                    items[wire].row,
                    junction
                )
            )
            for (const wire of others) sets.join(first, wire)
            return first === undefined ? [] : [{ junction, wire: first }]
        })
    }

    /**
     * Numbers the groups of drawn wires for nets without a name.
     * @param {object[]} items Connectable items.
     * @param {KicadSchematicConnectionSets} sets Connected items.
     * @returns {Map<number, number>} Numbers by the earliest item of a group.
     */
    static #wireNumbers(items, sets) {
        const numbers = new Map()
        for (const [index, item] of items.entries()) {
            if (item.kind !== 'segments') continue
            const root = sets.find(index)
            if (!numbers.has(root)) numbers.set(root, numbers.size)
        }
        return numbers
    }

    /**
     * Connects everything on the sheet that carries the same net name.
     * @param {object[]} items Connectable items.
     * @param {KicadSchematicConnectionSets} sets Connected items.
     * @returns {void}
     */
    static #joinNames(items, sets) {
        const firstByName = new Map()
        for (const [index, { name }] of items.entries()) {
            if (!name) continue
            if (firstByName.has(name)) {
                sets.join(firstByName.get(name), index)
            } else {
                firstByName.set(name, index)
            }
        }
    }

    /**
     * Checks whether connected items form a net. A single pin or sheet pin
     * without a wire and without a name is not connected.
     * @param {object[]} group Connected items.
     * @returns {boolean}
     */
    static #isNet(group) {
        return (
            group.length > 1 ||
            group[0].kind === 'segments' ||
            Boolean(group[0].name)
        )
    }

    /**
     * Builds one net row.
     * @param {string} name Net name.
     * @param {object[]} group Connected items.
     * @param {object[]} junctions Junctions on the wires of the net.
     * @returns {object}
     */
    static #net(name, group, junctions) {
        const net = {
            name,
            segments: [],
            labels: [],
            powerPorts: [],
            pins: [],
            ports: [],
            junctions,
            busEntries: [],
            sheetEntries: []
        }
        for (const { kind, row } of group) net[kind].push(row)

        return net
    }

    /**
     * Picks the name of a net that carries one or more names. The strongest
     * kind wins, and among names of one kind the first in the alphabet.
     * @param {object[]} group Connected items.
     * @returns {string | undefined}
     */
    static #netName(group) {
        for (const nameKind of NAME_KINDS) {
            const [name] = group
                .filter((item) => item.name && item.nameKind === nameKind)
                .map((item) => item.name)
                .sort()
            if (name) return name
        }

        return undefined
    }

    /**
     * Resolves a pin connection point.
     * @param {object} pin Pin.
     * @returns {{ x: number, y: number }}
     */
    static #pinConnectionPoint(pin) {
        if (pin.orientation === 'left') {
            return { x: pin.x - pin.length, y: pin.y }
        }
        if (pin.orientation === 'right') {
            return { x: pin.x + pin.length, y: pin.y }
        }
        if (pin.orientation === 'top')
            return { x: pin.x, y: pin.y - pin.length }
        return { x: pin.x, y: pin.y + pin.length }
    }

    /**
     * Checks if a point lies on a segment.
     * @param {object} line Line segment.
     * @param {{ x: number, y: number }} point Point.
     * @returns {boolean}
     */
    static #lineContainsPoint(line, point) {
        const x1 = Number(line.x1) || 0
        const y1 = Number(line.y1) || 0
        const x2 = Number(line.x2) || 0
        const y2 = Number(line.y2) || 0
        const px = Number(point?.x) || 0
        const py = Number(point?.y) || 0

        if (
            px < Math.min(x1, x2) - LINE_TOLERANCE ||
            px > Math.max(x1, x2) + LINE_TOLERANCE ||
            py < Math.min(y1, y2) - LINE_TOLERANCE ||
            py > Math.max(y1, y2) + LINE_TOLERANCE
        ) {
            return false
        }

        const dx = x2 - x1
        const dy = y2 - y1
        const lengthSquared = dx * dx + dy * dy
        if (lengthSquared < LINE_TOLERANCE * LINE_TOLERANCE) {
            return KicadSchematicConnectionSets.samePlace(
                { x: x1, y: y1 },
                { x: px, y: py }
            )
        }

        const cross = (px - x1) * dy - (py - y1) * dx
        return Math.abs(cross) <= LINE_TOLERANCE * Math.sqrt(lengthSquared)
    }
}
