// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const COPPER_PAD_TYPES = new Set(['pcb_smtpad', 'pcb_plated_hole'])
// Labels of the pins of a package, such as 7, pin7, or the ball A3.
const PACKAGE_LABEL = /^(?:pin\d+|\d+|[A-Z]+[1-9]\d*)$/u
const PIN_HINT = /^pin[A-Za-z0-9_]+$/iu
const GRID_HINT = /^[A-Za-z]*\d[A-Za-z0-9_]*$/u

/**
 * What the rows tell about one source port.
 * @typedef {{ sourcePort: object, stated: string, isLinked: boolean, isUnnumbered: boolean }} PinFacts
 */

/**
 * Reads the numbers that join the pins of a symbol with the pads of its
 * footprint. KiCad allows pins and pads without a number, so what states none
 * gets none: a made-up number could be that of another pin or pad. Only a pin
 * whose rows name its pad, but no number, needs one to stay joined with it.
 */
export class CircuitJsonKicadProjectPinNumbers {
    /**
     * Reads the number of a pin. A port without a numeric one keeps the label
     * of the package, such as the ball A3, as its only hint or among others.
     * A name alone does not tell, because KiCad has pins without a number.
     * @param {object} port Schematic port row.
     * @param {object | null | undefined} sourcePort Source port row.
     * @returns {string} The number, or an empty text.
     */
    static ofPin(port, sourcePort) {
        const number = Utils.text(
            port.pin_number ??
                port.pinNumber ??
                sourcePort?.pin_number ??
                sourcePort?.pinNumber
        )
        if (number) return number
        const hints = CircuitJsonKicadProjectPinNumbers.#hints(
            sourcePort?.port_hints
        )
        const label =
            hints.length === 1
                ? hints[0]
                : hints.find((text) => PACKAGE_LABEL.test(text))
        return Utils.text(label).replace(/^pin(?=\d+$)/u, '')
    }

    /**
     * Reads the number that a pad or its source port states.
     * @param {object} pad Pad row.
     * @param {object | null | undefined} sourcePort Source port row.
     * @returns {string} The number, or an empty text.
     */
    static ofPad(pad, sourcePort) {
        const hints = CircuitJsonKicadProjectPinNumbers.#hints(
            pad.port_hints ?? sourcePort?.port_hints
        )
        const pinHint = hints.find((hint) => PIN_HINT.test(hint))
        return Utils.text(
            sourcePort?.pin_number ??
                pad.number ??
                (Utils.text(pad.name) ||
                    (pinHint ? pinHint.replace(/^pin/iu, '') : '') ||
                    hints.find((hint) => GRID_HINT.test(hint)) ||
                    hints[0])
        )
    }

    /**
     * Tells whether a row states that its pin has no number: its list of hints
     * is there, but empty. A row without a list says nothing about it.
     * @param {object | null | undefined} row Pad or source port row.
     * @returns {boolean}
     */
    static isUnnumbered(row) {
        return (
            Array.isArray(row?.port_hints) &&
            !CircuitJsonKicadProjectPinNumbers.#hints(row.port_hints).length
        )
    }

    /**
     * Finds the numbers that pins and their pads share, where the source port
     * alone does not tell them.
     * @param {object[]} elements CircuitJSON rows.
     * @param {{ byId: Map<string, object>, byComponentId: Map<string, object[]> }} sourcePorts Source ports by id and by part.
     * @param {Map<string, object>} pcbPorts Board ports by id.
     * @returns {Map<string, string>} Numbers by source port. An empty one belongs to a pin that has none.
     */
    static shared(elements, sourcePorts, pcbPorts) {
        const facts = new Map(
            [...sourcePorts.byId].map(([id, sourcePort]) => [
                id,
                {
                    sourcePort,
                    stated: CircuitJsonKicadProjectPinNumbers.ofPin(
                        {},
                        sourcePort
                    ),
                    isLinked: false,
                    isUnnumbered:
                        CircuitJsonKicadProjectPinNumbers.isUnnumbered(
                            sourcePort
                        )
                }
            ])
        )
        const taken = CircuitJsonKicadProjectPinNumbers.#collect(
            elements,
            facts,
            pcbPorts
        )
        const numbers = new Map()
        for (const [id, fact] of facts) {
            if (fact.stated || fact.isUnnumbered) numbers.set(id, fact.stated)
        }
        for (const [partId, ports] of sourcePorts.byComponentId) {
            const used = taken.get(partId) || new Set()
            for (const port of ports) {
                const number = CircuitJsonKicadProjectPinNumbers.#known(
                    numbers,
                    port
                )
                if (number) used.add(number)
            }
            ports.forEach((port, index) => {
                const id = Utils.text(port.source_port_id)
                if (numbers.has(id) || !facts.get(id)?.isLinked) return
                numbers.set(
                    id,
                    CircuitJsonKicadProjectPinNumbers.#free(used, index)
                )
            })
        }
        return numbers
    }

    /**
     * Numbers the pins of a part that no sheet draws. Those that say nothing
     * about their number, not even through a pad, get a free one. Those that
     * state to have none are left out.
     * @param {object} context Export context.
     * @param {object[]} sourcePorts Source ports of the part.
     * @returns {{ port: object, number: string }[]}
     */
    static standIn(context, sourcePorts) {
        const known = sourcePorts.map((sourcePort) =>
            CircuitJsonKicadProjectPinNumbers.#known(
                context.pinNumbers,
                sourcePort
            )
        )
        const used = new Set(known)
        return sourcePorts
            .map((port, index) => ({
                port,
                number:
                    known[index] ??
                    CircuitJsonKicadProjectPinNumbers.#free(used, index)
            }))
            .filter(({ number }) => number)
    }

    /**
     * Finds the number of a source port. What it states itself comes first,
     * because ports such as `+` and `-` can share an id.
     * @param {Map<string, string>} numbers Numbers by source port.
     * @param {object} sourcePort Source port row.
     * @returns {string | undefined} An empty text for a pin that has none, and nothing if no row tells.
     */
    static #known(numbers, sourcePort) {
        return (
            CircuitJsonKicadProjectPinNumbers.ofPin({}, sourcePort) ||
            numbers.get(Utils.text(sourcePort.source_port_id))
        )
    }

    /**
     * Adds what pads and drawn pins tell about their source ports.
     * @param {object[]} elements CircuitJSON rows.
     * @param {Map<string, PinFacts>} facts Facts by source port.
     * @param {Map<string, object>} pcbPorts Board ports by id.
     * @returns {Map<string, Set<string>>} Numbers of the pads by part.
     */
    static #collect(elements, facts, pcbPorts) {
        const partIds = new Map(
            elements
                .filter((element) => element?.type === 'pcb_component')
                .map((element) => [
                    Utils.text(element.pcb_component_id),
                    Utils.text(element.source_component_id)
                ])
        )
        const taken = new Map()
        for (const element of elements) {
            if (element?.type === 'schematic_port') {
                const fact = facts.get(Utils.text(element.source_port_id))
                if (!fact) continue
                fact.stated ||= CircuitJsonKicadProjectPinNumbers.ofPin(
                    element,
                    fact.sourcePort
                )
            }
            if (!COPPER_PAD_TYPES.has(element?.type)) continue
            const pcbPort = pcbPorts.get(Utils.text(element.pcb_port_id))
            const fact = facts.get(Utils.text(pcbPort?.source_port_id))
            const number = CircuitJsonKicadProjectPinNumbers.ofPad(
                element,
                fact?.sourcePort
            )
            const partId = partIds.get(Utils.text(element.pcb_component_id))
            if (partId && number) {
                if (!taken.has(partId)) taken.set(partId, new Set())
                taken.get(partId).add(number)
            }
            if (!fact) continue
            fact.stated ||= number
            fact.isLinked = true
            fact.isUnnumbered ||=
                CircuitJsonKicadProjectPinNumbers.isUnnumbered(element)
        }
        return taken
    }

    /**
     * Takes the first free number, beginning with the place of the pin.
     * @param {Set<string | undefined>} used Numbers of the part, to which the new one is added.
     * @param {number} index Place of the pin in its part.
     * @returns {string}
     */
    static #free(used, index) {
        let free = index + 1
        while (used.has(String(free))) free += 1
        used.add(String(free))
        return String(free)
    }

    /**
     * Lists the hints that hold a text.
     * @param {unknown} hints Hints of a row.
     * @returns {string[]}
     */
    static #hints(hints) {
        return (Array.isArray(hints) ? hints : [])
            .map((hint) => Utils.text(hint).trim())
            .filter(Boolean)
    }
}

Object.freeze(CircuitJsonKicadProjectPinNumbers.prototype)
Object.freeze(CircuitJsonKicadProjectPinNumbers)
