// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Computes the check words of barcodes, which are Reed-Solomon codes over bytes. */
export class ReedSolomonEncoder {
    /** @type {Uint8Array} */
    #powers = new Uint8Array(512)

    /** @type {Uint8Array} */
    #logarithms = new Uint8Array(256)

    /** @type {number} */
    #firstRoot

    /**
     * Prepares the arithmetic of a kind of barcode.
     * @param {number} polynomial Polynomial that the bytes are reduced with.
     * @param {number} firstRoot Exponent of the first root of the generator.
     */
    constructor(polynomial, firstRoot) {
        this.#firstRoot = firstRoot
        let value = 1
        for (let index = 0; index < 255; index += 1) {
            this.#powers[index] = value
            this.#powers[index + 255] = value
            this.#logarithms[value] = index
            value <<= 1
            if (value & 0x100) value ^= polynomial
        }
    }

    /**
     * Computes the check words of a block.
     * @param {number[]} data Data words.
     * @param {number} count Number of check words.
     * @returns {number[]}
     */
    encode(data, count) {
        const generator = this.#generator(count)
        const rest = new Array(count).fill(0)
        for (const word of data) {
            const factor = word ^ rest.shift()
            rest.push(0)
            for (let index = 0; index < count; index += 1) {
                rest[index] ^= this.#multiply(generator[index + 1], factor)
            }
        }
        return rest
    }

    /**
     * Builds the generator polynomial with its highest power first.
     * @param {number} count Number of check words.
     * @returns {number[]}
     */
    #generator(count) {
        let generator = [1]
        for (let index = 0; index < count; index += 1) {
            const root = this.#powers[(index + this.#firstRoot) % 255]
            const next = [...generator, 0]
            generator.forEach((value, place) => {
                next[place + 1] ^= this.#multiply(value, root)
            })
            generator = next
        }
        return generator
    }

    /**
     * Multiplies two bytes.
     * @param {number} a First byte.
     * @param {number} b Second byte.
     * @returns {number}
     */
    #multiply(a, b) {
        return a && b
            ? this.#powers[this.#logarithms[a] + this.#logarithms[b]]
            : 0
    }
}
