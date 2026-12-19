// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

/**
 * Reads the hide flag of KiCad symbols, pins, and texts. Older files store it
 * as a bare token, newer ones as a node with a value.
 */
export class KicadHideFlag {
    /**
     * Checks a node for its own hide flag.
     * @param {Array | undefined} node Pin, effects, or pin text settings node.
     * @returns {boolean}
     */
    static isSet(node) {
        const hide = SExpressionTree.child(node, 'hide')
        if (hide) return String(hide[1] ?? 'yes') !== 'no'
        return (node || []).slice(1).some((value) => String(value) === 'hide')
    }

    /**
     * Checks a property or another text. Its flag sits beside the settings of
     * the text or within its effects. The text itself comes before them, so a
     * text that reads like the flag stays visible.
     * @param {Array | undefined} node Text node.
     * @returns {boolean}
     */
    static isTextHidden(node) {
        const settings = (node || []).findIndex((entry) => Array.isArray(entry))
        return (
            (settings > 0 &&
                KicadHideFlag.isSet([node[0], ...node.slice(settings)])) ||
            KicadHideFlag.isSet(SExpressionTree.child(node, 'effects'))
        )
    }

    /**
     * Checks whether a library symbol hides the names of its pins.
     * @param {Array | undefined} symbol Library symbol node.
     * @returns {boolean}
     */
    static pinNamesHidden(symbol) {
        return KicadHideFlag.isSet(SExpressionTree.child(symbol, 'pin_names'))
    }

    /**
     * Checks whether a library symbol hides the numbers of its pins.
     * @param {Array | undefined} symbol Library symbol node.
     * @returns {boolean}
     */
    static pinNumbersHidden(symbol) {
        return KicadHideFlag.isSet(SExpressionTree.child(symbol, 'pin_numbers'))
    }
}

Object.freeze(KicadHideFlag.prototype)
Object.freeze(KicadHideFlag)
