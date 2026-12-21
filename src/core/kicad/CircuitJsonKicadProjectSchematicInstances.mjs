// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Tells KiCad on which sheet a placed symbol has which reference. Without it
 * KiCad draws a symbol, but leaves it out of the netlist.
 */
export class CircuitJsonKicadProjectSchematicInstances {
    /**
     * Returns the unique id of the sheet.
     * @param {object} context Export context.
     * @returns {string}
     */
    static sheetUuid(context) {
        return Utils.uuid('schematic:' + context.projectName)
    }

    /**
     * Builds the node that gives a placed symbol its reference.
     * @param {object} context Export context.
     * @param {string} reference Reference of the symbol.
     * @param {number} unit Unit of the symbol.
     * @returns {Array}
     */
    static node(context, reference, unit) {
        return [
            'instances',
            [
                'project',
                context.projectName,
                [
                    'path',
                    '/' +
                        CircuitJsonKicadProjectSchematicInstances.sheetUuid(
                            context
                        ),
                    ['reference', reference],
                    ['unit', unit]
                ]
            ]
        ]
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicInstances.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicInstances)
