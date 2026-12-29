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

/**
 * One place where a project shows a sheet.
 * @typedef {object} KicadSheetUse
 * @property {string} project Name of the project.
 * @property {string} path Identifier of the root sheet, then those of the sheet symbols that lead to this place.
 */

/** Reads for which parts a symbol of a sheet stands. */
export class KicadSymbolUses {
    /**
     * Lists the uses that a symbol states.
     * @param {Array} node Symbol node of the sheet.
     * @returns {KicadSymbolUse[]} None in files older than KiCad 7, where the root sheet keeps the references.
     */
    static of(node) {
        const { child, numberValue } = SExpressionTree
        return KicadSymbolUses.#paths(node).map(
            ({ project, path, stated }) => ({
                project,
                path,
                reference: String(child(stated, 'reference')?.[1] ?? ''),
                unit: numberValue(
                    child(stated, 'unit'),
                    KicadSymbolUnits.first.unit
                )
            })
        )
    }

    /**
     * Lists the places where projects show a sheet. Its symbols state them, and
     * so do the sheet symbols on it. A sheet that a project shows no more keeps
     * the places that it had.
     * @param {Array[]} nodes Symbols and sheet symbols of the sheet.
     * @returns {KicadSheetUse[]} Every place once. None in files older than KiCad 7.
     */
    static ofSheet(nodes) {
        const uses = new Map()
        for (const { project, path } of nodes.flatMap(KicadSymbolUses.#paths)) {
            uses.set(JSON.stringify([project, path]), { project, path })
        }
        return [...uses.values()]
    }

    /**
     * Lists the paths that a symbol or a sheet symbol states.
     * @param {Array} node Node of the sheet.
     * @returns {{ project: string, path: string, stated: Array }[]} Paths with the node that holds what counts there.
     */
    static #paths(node) {
        const { child, children } = SExpressionTree
        return children(child(node, 'instances'), 'project').flatMap(
            (project) =>
                children(project, 'path').map((stated) => ({
                    project: String(project[1] ?? ''),
                    path: String(stated[1] ?? ''),
                    stated
                }))
        )
    }
}
