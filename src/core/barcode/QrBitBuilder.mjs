// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const ALPHANUMERIC = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'

/** The ways to write characters, the preferred ones first. Lengths are bits in sixths. */
const MODES = [
    { name: 'numeric', length: 20, allows: (byte) => byte >= 48 && byte <= 57 },
    {
        name: 'alphanumeric',
        length: 33,
        allows: (byte) => ALPHANUMERIC.includes(String.fromCharCode(byte))
    },
    { name: 'byte', length: 48, allows: () => true }
]

/** Writes texts as the bits of QR codes and Micro QR codes. */
export class QrBitBuilder {
    /**
     * Writes a text with the fewest bits.
     * @param {number[]} bytes Characters.
     * @param {{ indicator: (mode: string) => { value: number, length: number }, countLength: (mode: string) => number }} format Bits in front of a part of the text. A mode without a count is not allowed.
     * @returns {number[] | null} Bits, or none if a character has no mode.
     */
    static bits(bytes, format) {
        const parts = QrBitBuilder.#parts(bytes, format)
        if (!parts) return null

        const bits = []
        for (const { mode, from, to } of parts) {
            const indicator = format.indicator(mode)
            const countLength = format.countLength(mode)
            if (to - from >= 1 << countLength) return null
            QrBitBuilder.append(bits, indicator.value, indicator.length)
            QrBitBuilder.append(bits, to - from, countLength)
            QrBitBuilder.#appendText(bits, bytes.slice(from, to), mode)
        }
        return bits
    }

    /**
     * Appends a number to a list of bits.
     * @param {number[]} bits Bits.
     * @param {number} value Number.
     * @param {number} length Number of bits.
     * @returns {void}
     */
    static append(bits, value, length) {
        for (let index = length - 1; index >= 0; index -= 1) {
            bits.push((value >>> index) & 1)
        }
    }

    /**
     * Splits a text into parts that need the fewest bits together. It keeps the
     * best way to the end of every character for each mode that can follow.
     * @param {number[]} bytes Characters.
     * @param {{ indicator: (mode: string) => { length: number }, countLength: (mode: string) => number }} format Bits in front of a part.
     * @returns {{ mode: string, from: number, to: number }[] | null}
     */
    static #parts(bytes, format) {
        const modes = MODES.filter(({ name }) => format.countLength(name) > 0)
        const heads = modes.map(
            ({ name }) =>
                (format.indicator(name).length + format.countLength(name)) * 6
        )
        let lengths = heads
        const used = bytes.map((byte) => {
            const own = modes.map((mode, index) =>
                mode.allows(byte) ? lengths[index] + mode.length : Infinity
            )
            const from = own.map((_, index) => index)
            lengths = own.map((length, index) => {
                let best = length
                own.forEach((other, place) => {
                    // A part ends with a whole bit.
                    const switched = Math.ceil(other / 6) * 6 + heads[index]
                    if (switched < best) {
                        best = switched
                        from[index] = place
                    }
                })
                return best
            })
            return from
        })
        if (Math.min(...lengths) === Infinity) return null

        const parts = []
        let current = lengths.indexOf(Math.min(...lengths))
        for (let place = bytes.length - 1; place >= 0; place -= 1) {
            current = used[place][current]
            const mode = modes[current].name
            if (parts[0]?.mode === mode) parts[0].from = place
            else parts.unshift({ mode, from: place, to: place + 1 })
        }
        return parts
    }

    /**
     * Appends the characters of one part.
     * @param {number[]} bits Bits.
     * @param {number[]} bytes Characters.
     * @param {string} mode Mode of the part.
     * @returns {void}
     */
    static #appendText(bits, bytes, mode) {
        if (mode === 'byte') {
            bytes.forEach((byte) => QrBitBuilder.append(bits, byte, 8))
            return
        }
        const text = String.fromCharCode(...bytes)
        if (mode === 'numeric') {
            for (const digits of text.match(/.{1,3}/gu)) {
                QrBitBuilder.append(bits, Number(digits), digits.length * 3 + 1)
            }
            return
        }
        for (const [first, second] of text.match(/.{1,2}/gu)) {
            const value = ALPHANUMERIC.indexOf(first)
            if (second) {
                QrBitBuilder.append(
                    bits,
                    value * 45 + ALPHANUMERIC.indexOf(second),
                    11
                )
            } else QrBitBuilder.append(bits, value, 6)
        }
    }
}
