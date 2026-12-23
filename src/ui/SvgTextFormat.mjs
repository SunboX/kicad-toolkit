// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const MARKUP_CHARACTERS = /[&<>]/u
const POINT = 46
const ZERO = 48

/**
 * Writes the numbers and texts of drawings. A large board holds hundreds of
 * thousands of them, so the common cases take the shortest way.
 */
export class SvgTextFormat {
    /**
     * Writes a number without needless zeros.
     * @param {unknown} value Number, zero if missing.
     * @param {number} digits Most decimals to write, at least one.
     * @returns {string}
     */
    static number(value, digits) {
        const number = Number(value || 0)
        if (Number.isSafeInteger(number)) return String(number)

        const text = number.toFixed(digits)
        let end = text.length
        while (text.charCodeAt(end - 1) === ZERO) end -= 1
        if (text.charCodeAt(end - 1) === POINT) end -= 1
        return text.slice(0, end)
    }

    /**
     * Escapes the text of an element.
     * @param {unknown} value Raw value.
     * @returns {string}
     */
    static text(value) {
        const text = String(value ?? '')
        return MARKUP_CHARACTERS.test(text)
            ? text
                  .replaceAll('&', '&amp;')
                  .replaceAll('<', '&lt;')
                  .replaceAll('>', '&gt;')
            : text
    }

    /**
     * Escapes the value of an attribute.
     * @param {unknown} value Raw value.
     * @returns {string}
     */
    static attribute(value) {
        return SvgTextFormat.text(value).replaceAll('"', '&quot;')
    }
}
