// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

/**
 * Reads the unique ids that KiCad gives to the items of a file.
 */
export class KicadItemId {
    /** Time stamp that files up to KiCad 5 use as an id. */
    static #TIME_STAMP = /^[0-9a-f]{1,8}$/iu

    /**
     * Returns the unique id of an item. Files up to KiCad 7 call it a time
     * stamp.
     * @param {Array | undefined} node Item node.
     * @returns {string} Unique id, or an empty text.
     */
    static of(node) {
        return SExpressionTree.textValue(
            SExpressionTree.child(node, 'uuid') ||
                SExpressionTree.child(node, 'tstamp')
        )
    }

    /**
     * Returns the ids of the sheet symbols that lead to the symbol of a
     * footprint, and that of the symbol. A time stamp is written as the id
     * into which KiCad turns it on a sheet.
     * @param {Array | undefined} node Footprint node.
     * @returns {string} Path such as `/sheet/symbol`, or an empty text.
     */
    static pathOf(node) {
        return SExpressionTree.textValue(SExpressionTree.child(node, 'path'))
            .split('/')
            .map((id) =>
                KicadItemId.#TIME_STAMP.test(id)
                    ? '00000000-0000-0000-0000-' + id.padStart(12, '0')
                    : id
            )
            .join('/')
            .toLowerCase()
    }
}
