// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

const { booleanValue, child } = SExpressionTree

/**
 * Turns texts of boards the way KiCad does, which keeps the texts of
 * footprints readable from below or from the right.
 */
export class KicadPcbUprightText {
    /**
     * Checks whether KiCad keeps a text of a footprint upright. Files note
     * only the texts that are unlocked from this rule.
     * @param {Array | undefined} node Text node.
     * @returns {boolean}
     */
    static isKept(node) {
        const unlocked = child(node, 'unlocked')
        if (!unlocked && child(node, 'at')?.map(String).includes('unlocked')) {
            return false
        }

        if (!unlocked) return true
        if (unlocked.length === 1) return false

        return !booleanValue(unlocked[1], true)
    }

    /**
     * Checks whether KiCad keeps the text of a dimension upright. On a board
     * it does so for texts that follow the line of their dimension, which the
     * text of a leader never does.
     * @param {Array | undefined} node Dimension node.
     * @param {boolean} isInFootprint Whether a footprint owns the dimension.
     * @returns {boolean}
     */
    static isKeptInDimension(node, isInFootprint) {
        const isAligned =
            String(child(node, 'type')?.[1] ?? '') !== 'leader' &&
            booleanValue(
                child(child(node, 'style'), 'keep_text_aligned')?.[1],
                false
            )
        return (
            isAligned ||
            (isInFootprint &&
                KicadPcbUprightText.isKept(child(node, 'gr_text')))
        )
    }

    /**
     * Turns a text that would stand on its head by half a turn, as
     * PCB_TEXT::GetDrawRotation() of KiCad does.
     * @param {number} rotation Stated angle in degrees.
     * @returns {number} Angle above -90 and up to 90 degrees.
     */
    static rotation(rotation) {
        const value = (((Number(rotation) || 0) % 180) + 180) % 180
        return value > 90 ? value - 180 : value
    }
}
