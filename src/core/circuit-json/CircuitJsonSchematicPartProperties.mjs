// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Combines the properties that the placed units of one schematic part carry.
 */
export class CircuitJsonSchematicPartProperties {
    /**
     * Combines the properties of all units of one part. The unit with the
     * lowest number that fills a property decides its value, as in the netlist
     * of KiCad. Symbols that repeat a unit number are different parts without a
     * reference of their own yet, so only the first of them counts.
     * @param {Record<string, any>[]} units Placed symbols with one reference.
     * @returns {Record<string, unknown>} Values by property name.
     */
    static combine(units) {
        const unitsByNumber = new Map()
        for (const unit of units) {
            const number = Number(unit.unit) || 1
            if (!unitsByNumber.has(number)) unitsByNumber.set(number, unit)
        }

        const values = new Map()
        for (const [, unit] of [...unitsByNumber].sort(
            ([left], [right]) => left - right
        )) {
            for (const [name, value] of Object.entries(unit.properties || {})) {
                if (!String(values.get(name) ?? '').trim()) {
                    values.set(name, value)
                }
            }
        }

        return Object.fromEntries(values)
    }
}

Object.freeze(CircuitJsonSchematicPartProperties.prototype)
Object.freeze(CircuitJsonSchematicPartProperties)
