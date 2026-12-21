// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

// The toolkits state this color where a sheet names none, so it is no color of
// its own. KiCad then takes the color of the drawing layer.
const DEFAULT_INK = '#1f2430'
const HEX_COLOR = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu
const RGB_COLOR = /^rgba?\(([^)]*)\)$/iu

/**
 * Turns the colors of schematic rows into color nodes of KiCad.
 */
export class CircuitJsonKicadProjectSchematicColor {
    /**
     * Builds the color node of a line, an area, or a text.
     * @param {unknown} value CSS color of a row.
     * @returns {Array | null} Nothing for a color that KiCad chooses itself.
     */
    static node(value) {
        if (!CircuitJsonKicadProjectSchematicColor.isOwn(value)) return null
        const channels = CircuitJsonKicadProjectSchematicColor.#channels(value)
        return channels ? ['color', ...channels] : null
    }

    /**
     * Tells whether a row states a color that differs from the default.
     * @param {unknown} value CSS color of a row.
     * @returns {boolean}
     */
    static isOwn(value) {
        const channels = CircuitJsonKicadProjectSchematicColor.#channels(value)
        return (
            channels !== null &&
            channels[3] > 0 &&
            !CircuitJsonKicadProjectSchematicColor.same(value, DEFAULT_INK)
        )
    }

    /**
     * Tells whether a color leaves an area empty.
     * @param {unknown} value CSS color of a row.
     * @returns {boolean}
     */
    static isTransparent(value) {
        const text = Utils.text(value).trim().toLowerCase()
        if (text === 'none' || text === 'transparent') return true
        return CircuitJsonKicadProjectSchematicColor.#channels(value)?.[3] === 0
    }

    /**
     * Compares two colors.
     * @param {unknown} left First CSS color.
     * @param {unknown} right Second CSS color.
     * @returns {boolean}
     */
    static same(left, right) {
        const first = CircuitJsonKicadProjectSchematicColor.#channels(left)
        const second = CircuitJsonKicadProjectSchematicColor.#channels(right)
        return (
            first !== null &&
            second !== null &&
            first.every((channel, index) => channel === second[index])
        )
    }

    /**
     * Reads red, green, blue, and opacity.
     * @param {unknown} value CSS color.
     * @returns {number[] | null}
     */
    static #channels(value) {
        const text = Utils.text(value).trim()
        const digits = HEX_COLOR.exec(text)?.[1]
        if (digits) {
            const pairs =
                digits.length < 6
                    ? [...digits].map((digit) => digit + digit)
                    : digits.match(/../gu)
            const [red, green, blue, opacity = 255] = pairs.map((pair) =>
                Number.parseInt(pair, 16)
            )
            return [red, green, blue, Utils.round(opacity / 255)]
        }

        const parts = RGB_COLOR.exec(text)?.[1]
            .split(/[\s,/]+/u)
            .filter(Boolean)
        if (!parts || parts.length < 3 || parts.length > 4) return null
        const channels = parts.map((part, index) => {
            const number = Number.parseFloat(part)
            if (!part.endsWith('%')) return number
            return (number / 100) * (index < 3 ? 255 : 1)
        })
        if (!channels.every((channel) => Number.isFinite(channel))) return null
        const [red, green, blue, opacity = 1] = channels
        return [
            ...[red, green, blue].map((channel) =>
                Math.min(255, Math.max(0, Math.round(channel)))
            ),
            Utils.round(Math.min(1, Math.max(0, opacity)))
        ]
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicColor.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicColor)
