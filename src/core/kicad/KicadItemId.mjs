// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

/**
 * Reads the unique ids that KiCad gives to the items of a file.
 */
export class KicadItemId {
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
}
