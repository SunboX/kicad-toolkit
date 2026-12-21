// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'

/**
 * Fills in the fields that the texts of a symbol name, such as `${VALUE}`.
 */
export class KicadSymbolTextVariables {
    /**
     * Collects what the texts of a symbol may name: its fields and, on a
     * sheet, the letter of the placed unit. KiCad puts that letter behind the
     * reference of a symbol with several units.
     * @param {Iterable<[string, unknown]>} fields Names and values of the fields.
     * @param {{ unit: number, unitCount: number }} [placed] Placed unit and the number of units.
     * @returns {Map<string, string>} Values by upper-case name.
     */
    static of(fields, placed) {
        const variables = new Map(
            Array.from(fields, ([name, value]) => [
                String(name).toUpperCase(),
                String(value ?? '')
            ])
        )
        if (!placed) return variables

        const letters = KicadSymbolUnits.letters(placed.unit)
        variables.set('UNIT', letters)
        if (placed.unitCount > 1 && variables.has('REFERENCE')) {
            variables.set('REFERENCE', variables.get('REFERENCE') + letters)
        }
        return variables
    }

    /**
     * Fills in the values. A name that the symbol does not know stays as it is
     * written, for example the title of the sheet.
     * @param {string} value Text with variables.
     * @param {Map<string, string>} variables Values by upper-case name.
     * @returns {string}
     */
    static expand(value, variables) {
        return value.replace(
            /\$\{([^{}]+)\}/gu,
            (written, name) =>
                variables.get(name.trim().toUpperCase()) ?? written
        )
    }
}

Object.freeze(KicadSymbolTextVariables.prototype)
Object.freeze(KicadSymbolTextVariables)
