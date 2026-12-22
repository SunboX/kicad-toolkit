// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const [ASCII, C40, TEXT, X12, EDIFACT, BASE256] = [
    'ascii',
    'c40',
    'text',
    'x12',
    'edifact',
    'base256'
]

/** Words that switch from ASCII to another mode. */
const LATCHES = {
    [C40]: 230,
    [TEXT]: 239,
    [X12]: 238,
    [EDIFACT]: 240,
    [BASE256]: 231
}
/** Modes that write three characters into two words. */
const TRIPLE_MODES = [C40, TEXT, X12]
const UNLATCH = 254
const UPPER_SHIFT = 235
const CHARACTER_SET = 241
const UTF_8 = 26
const PUNCTUATION = '!"#$%&\'()*+,-./:;<=>?@[\\]^_'

/**
 * Writes texts as the words of Data Matrix codes. It keeps the shortest way to
 * the end of every character for each mode that the way can end in. A text can
 * have several ways of one length. The choice among them follows the encoder of
 * KiCad, so that the code on a board looks as it is made.
 */
export class DataMatrixTextEncoder {
    /** @type {number[]} */
    #bytes

    /** @type {number[]} */
    #sizes

    /** @type {number} */
    #start

    /**
     * Prepares a text.
     * @param {number[]} bytes Characters.
     * @param {number[]} sizes Numbers of words that codes hold, in order.
     * @param {number} start Number of words in front of the text.
     */
    constructor(bytes, sizes, start) {
        this.#bytes = bytes
        this.#sizes = sizes
        this.#start = start
    }

    /**
     * Writes a text with the fewest words.
     * @param {string} text Text.
     * @param {number[]} sizes Numbers of words that codes hold, in order.
     * @returns {number[] | null} Words, or none if no code holds the text.
     */
    static words(text, sizes) {
        const bytes = [...new TextEncoder().encode(text)]
        // Texts beyond plain ASCII name their character set, UTF-8.
        const head = bytes.some((byte) => byte > 127)
            ? [CHARACTER_SET, UTF_8 + 1]
            : []
        // Two digits per word are the most that a code holds.
        if (bytes.length > sizes.at(-1) * 2) return null
        const words = new DataMatrixTextEncoder(
            bytes,
            sizes,
            head.length
        ).#encode(head)
        return words.length <= sizes.at(-1) ? words : null
    }

    /**
     * Finds the shortest way through the text and writes its words.
     * @param {number[]} head Words in front of the text.
     * @returns {number[]}
     */
    #encode(head) {
        const count = this.#bytes.length
        const ways = Array.from({ length: count + 1 }, () => new Map())
        this.#addSteps(ways, 0, null)
        for (let place = 1; place < count; place += 1) {
            for (const mode of [ASCII, C40, TEXT, X12, EDIFACT, BASE256]) {
                const way = ways[place].get(mode)
                if (way) this.#addSteps(ways, place, way)
            }
        }

        let best = null
        let bestSize = Infinity
        for (const mode of [ASCII, C40, TEXT, X12, EDIFACT, BASE256]) {
            const way = ways[count].get(mode)
            if (!way) continue
            const size = way.size + this.#endWords(way)
            if (size < bestSize) {
                best = way
                bestSize = size
            }
        }
        const steps = []
        for (let step = best; step; step = step.previous) steps.unshift(step)
        return this.#write(steps, head)
    }

    /**
     * Adds all steps that can follow a way.
     * @param {Map<string, object>[]} ways Best ways by place and mode.
     * @param {number} from Place of the next character.
     * @param {object | null} previous Way so far.
     * @returns {void}
     */
    #addSteps(ways, from, previous) {
        const add = (mode, length) => {
            const step = this.#step(mode, from, length, previous)
            const known = ways[from + length].get(step.endMode)
            if (!known || known.size > step.size) {
                ways[from + length].set(step.endMode, step)
            }
        }
        const bytes = this.#bytes
        if (previous?.endMode !== EDIFACT) {
            add(ASCII, this.#isDigits(from, 2) ? 2 : 1)
            for (const mode of bytes.length - from < 3 ? [] : [C40, TEXT]) {
                const { length } = this.#triples(from, mode)
                if (length) add(mode, length)
            }
            const next = bytes.slice(from, from + 3)
            if (
                next.length === 3 &&
                next.every((byte) => DataMatrixTextEncoder.#x12(byte) !== null)
            ) {
                add(X12, 3)
            }
            add(BASE256, 1)
        }
        for (let length = 1; length <= 4; length += 1) {
            const byte = bytes[from + length - 1]
            if (!(byte >= 32 && byte <= 94)) break
            add(EDIFACT, length)
        }
    }

    /**
     * Builds one step of a way with its number of words.
     * @param {string} mode Mode.
     * @param {number} from Place of the first character.
     * @param {number} length Number of characters.
     * @param {object | null} previous Way so far.
     * @returns {object}
     */
    #step(mode, from, length, previous) {
        const before = previous ? previous.endMode : ASCII
        const run =
            mode === BASE256 ? (before === BASE256 ? previous.run : 0) + 1 : 0
        let size =
            (previous ? previous.size : this.#start) +
            this.#latch(before, mode).length
        if (mode === ASCII) {
            size += this.#bytes[from] > 127 ? 2 : 1
            // One or two last characters rather join the triples in front.
            if (
                TRIPLE_MODES.includes(before) &&
                from + 2 >= this.#bytes.length
            ) {
                size += 1
            }
        } else if (mode === X12) size += 2
        else if (mode === EDIFACT) size += 3
        else if (mode === BASE256) {
            // The number of bytes stands in front of them, in one or two words.
            size += run === 1 || run === 250 ? 2 : 1
        } else size += this.#triples(from, mode).words.length

        const step = { mode, from, length, previous, size, run, endMode: mode }
        step.endMode = this.#endMode(step)
        return step
    }

    /**
     * Resolves the mode that a step ends in. EDIFACT ends on its own where the
     * rest of the text fills the code.
     * @param {{ mode: string, from: number, length: number, size: number }} step Step.
     * @returns {string}
     */
    #endMode({ mode, from, length, size }) {
        if (mode !== EDIFACT) return mode
        if (length < 4) return ASCII
        const rest = this.#lastAsciiWords(from + length)
        return rest > 0 && this.#freeWords(size + rest) <= 2 - rest
            ? ASCII
            : mode
    }

    /**
     * Counts the words that end a text. The modes with triples return to ASCII
     * in front of the padding.
     * @param {{ endMode: string, size: number }} step Last step.
     * @returns {number}
     */
    #endWords({ endMode, size }) {
        return TRIPLE_MODES.includes(endMode) && this.#freeWords(size) ? 1 : 0
    }

    /**
     * Counts the words that a code has left beside a number of words.
     * @param {number} count Number of words.
     * @returns {number}
     */
    #freeWords(count) {
        return (this.#sizes.find((size) => size >= count) ?? count) - count
    }

    /**
     * Counts the ASCII words of the last characters.
     * @param {number} from Place of the first character.
     * @returns {number} One or two words, or none if there are more.
     */
    #lastAsciiWords(from) {
        const rest = this.#bytes.slice(from)
        if (rest.length > 4 || rest.some((byte) => byte > 127)) return 0
        let words = 0
        for (let place = 0; place < rest.length; words += 1) {
            place += this.#isDigits(from + place, 2) ? 2 : 1
        }
        // A digit alone may stand in front of the pair as well.
        if (rest.length === 3 && this.#isDigits(from + 1, 2)) return 2
        return words <= 2 ? words : 0
    }

    /**
     * Returns whether the next characters are digits.
     * @param {number} from Place of the first character.
     * @param {number} count Number of characters.
     * @returns {boolean}
     */
    #isDigits(from, count) {
        const next = this.#bytes.slice(from, from + count)
        return (
            next.length === count &&
            next.every((byte) => byte >= 48 && byte <= 57)
        )
    }

    /**
     * Writes characters until their values fill whole triples.
     * @param {number} from Place of the first character.
     * @param {string} mode Mode, C40 or text.
     * @returns {{ length: number, words: number[] }} Number of characters, none if the text ends before.
     */
    #triples(from, mode) {
        const values = []
        for (let place = from; place < this.#bytes.length; place += 1) {
            values.push(
                ...DataMatrixTextEncoder.#values(this.#bytes[place], mode)
            )
            const isLast = place + 1 === this.#bytes.length
            if (
                values.length % 3 === 0 ||
                (values.length % 3 === 2 && isLast)
            ) {
                return {
                    length: place + 1 - from,
                    words: DataMatrixTextEncoder.#pack(values)
                }
            }
        }
        return { length: 0, words: [] }
    }

    /**
     * Lists the values of a character in the modes C40 and text.
     * @param {number} byte Character.
     * @param {string} mode Mode.
     * @returns {number[]}
     */
    static #values(byte, mode) {
        if (byte > 127) {
            return [1, 30, ...DataMatrixTextEncoder.#values(byte - 128, mode)]
        }
        if (byte === 32) return [3]
        if (byte >= 48 && byte <= 57) return [byte - 44]
        if (byte < 32) return [0, byte]
        const mark = PUNCTUATION.indexOf(String.fromCharCode(byte))
        if (mark >= 0) return [1, mark]
        // The mode text has the small letters where C40 has the capital ones.
        const main = mode === C40 ? 65 : 97
        if (byte >= main && byte < main + 26) return [byte - main + 14]
        return [2, byte >= 96 ? byte - 96 : byte - 64]
    }

    /**
     * Resolves the value of a character in the mode X12.
     * @param {number} byte Character.
     * @returns {number | null}
     */
    static #x12(byte) {
        if (byte >= 48 && byte <= 57) return byte - 44
        if (byte >= 65 && byte <= 90) return byte - 51
        const place = [13, 42, 62, 32].indexOf(byte)
        return place < 0 ? null : place
    }

    /**
     * Packs three values into two words each.
     * @param {number[]} values Values, two or three in the last triple.
     * @returns {number[]}
     */
    static #pack(values) {
        const words = []
        for (let place = 0; place < values.length; place += 3) {
            const [a, b, c = 0] = values.slice(place, place + 3)
            const value = a * 1600 + b * 40 + c + 1
            words.push(value >> 8, value & 255)
        }
        return words
    }

    /**
     * Lists the words that switch between two modes.
     * @param {string} from Mode in use.
     * @param {string} to Next mode.
     * @returns {number[]}
     */
    #latch(from, to) {
        if (from === to) return []
        return [
            ...(TRIPLE_MODES.includes(from) ? [UNLATCH] : []),
            ...(to === ASCII ? [] : [LATCHES[to]])
        ]
    }

    /**
     * Writes the words of all steps.
     * @param {object[]} steps Steps.
     * @param {number[]} head Words in front of the text.
     * @returns {number[]}
     */
    #write(steps, head) {
        const words = [...head]
        let mode = ASCII
        for (const [index, step] of steps.entries()) {
            words.push(...this.#latch(mode, step.mode))
            if (step.run === 1) {
                let last = index
                while (steps[last + 1]?.run > 1) last += 1
                // Bytes that fill the code up to its end need no number.
                const isFull =
                    last === steps.length - 1 &&
                    this.#freeWords(steps[last].size) === 0
                const count = isFull ? 0 : steps[last].run
                this.#pushMixed(
                    words,
                    count < 250
                        ? [count]
                        : [Math.floor(count / 250) + 249, count % 250]
                )
            }
            if (step.mode === BASE256) {
                this.#pushMixed(words, [this.#bytes[step.from]])
            } else words.push(...this.#stepWords(step))
            mode = step.endMode
        }
        if (this.#endWords(steps.at(-1))) words.push(UNLATCH)
        return words
    }

    /**
     * Writes the characters of a step.
     * @param {{ mode: string, from: number, length: number }} step Step.
     * @returns {number[]}
     */
    #stepWords({ mode, from, length }) {
        const bytes = this.#bytes.slice(from, from + length)
        if (mode === ASCII) {
            if (length === 2) {
                return [(bytes[0] - 48) * 10 + bytes[1] - 48 + 130]
            }
            return bytes[0] > 127
                ? [UPPER_SHIFT, bytes[0] - 127]
                : [bytes[0] + 1]
        }
        if (mode === X12) {
            return DataMatrixTextEncoder.#pack(
                bytes.map((byte) => DataMatrixTextEncoder.#x12(byte))
            )
        }
        if (mode !== EDIFACT) return this.#triples(from, mode).words
        // Four characters of six bits, or a sign that ends the mode.
        const [a, b, c, d] = [...bytes.map((byte) => byte & 63), 31, 0, 0, 0]
        const value = (a << 18) | (b << 12) | (c << 6) | d
        return [value >> 16, (value >> 8) & 255, value & 255]
    }

    /**
     * Appends bytes that change with their place, so that equal bytes do not
     * form a pattern.
     * @param {number[]} words Words.
     * @param {number[]} bytes Bytes.
     * @returns {void}
     */
    #pushMixed(words, bytes) {
        for (const byte of bytes) {
            words.push((byte + ((149 * (words.length + 1)) % 255) + 1) & 255)
        }
    }
}
