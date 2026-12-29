// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

/**
 * One use of a symbol. A sheet that a project shows several times holds each of
 * its symbols once, and every use has a reference of its own.
 * @typedef {object} KicadSymbolUse
 * @property {string} project Name of the project.
 * @property {string} path Identifiers of the sheets from the root to the symbol.
 * @property {string} reference Reference of the part in this use.
 * @property {number} unit Unit of the part that the symbol shows in this use.
 */

/** Reads for which parts a symbol of a sheet stands. */
export class KicadSymbolUses {
    /**
     * Lists the uses that a symbol states.
     * @param {Array} node Symbol node of the sheet.
     * @returns {KicadSymbolUse[]} None in files older than KiCad 7, where the root sheet keeps the references.
     */
    static of(node) {
        const { child, children, numberValue } = SExpressionTree
        return children(child(node, 'instances'), 'project').flatMap(
            (project) =>
                children(project, 'path').map((path) => ({
                    project: String(project[1] ?? ''),
                    path: String(path[1] ?? ''),
                    reference: String(child(path, 'reference')?.[1] ?? ''),
                    unit: numberValue(
                        child(path, 'unit'),
                        KicadSymbolUnits.first.unit
                    )
                }))
        )
    }
}
