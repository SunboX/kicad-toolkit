// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadLayerResolver } from './KicadLayerResolver.mjs'

/**
 * Converts the angles of board texts. KiCad counts them against the clock as
 * seen from the top, whether a text is mirrored or not. Models count the texts
 * on layers of the bottom as that side is seen, so with the clock.
 */
export class KicadPcbTextTurn {
    /**
     * Converts the angle of a file to the angle of a model.
     * @param {number} rotation Angle against the clock, seen from the top.
     * @param {string} layer Layer of the text.
     * @returns {number} Angle in degrees.
     */
    static toModel(rotation, layer) {
        const value = Number(rotation) || 0
        return value && KicadLayerResolver.sideFromLayer(layer) === 'back'
            ? -value
            : value
    }

    /**
     * Resolves the angle of a text of a model as KiCad counts it.
     * @param {{ rotation?: number, layer?: string, side?: string } | null | undefined} text Text.
     * @returns {number} Angle against the clock in degrees, seen from the top.
     */
    static fromTop(text) {
        const value = Number(text?.rotation) || 0
        const side = text?.layer
            ? KicadLayerResolver.sideFromLayer(text.layer)
            : text?.side
        return value && side === 'back' ? -value : value
    }
}
