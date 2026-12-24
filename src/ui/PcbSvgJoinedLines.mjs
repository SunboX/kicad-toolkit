// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SvgTextFormat } from './SvgTextFormat.mjs'

// More lines hardly save anything, but browsers would paint far parts of a
// board for each small part of it that is in view.
const mostJoinedLines = 16

/**
 * Collects the markup of a drawing and writes neighboring lines with the same
 * attributes as one path. Everything stays above and below the same objects.
 */
export class PcbSvgJoinedLines {
    /** @type {string[]} */
    #elements = []
    /** @type {string} */
    #attributes = ''
    /** @type {{ start: { x: number, y: number }, end: { x: number, y: number } }[]} */
    #lines = []

    /**
     * Adds one straight line.
     * @param {string} attributes Attributes that lines may share.
     * @param {{ x: number, y: number }} start Start point.
     * @param {{ x: number, y: number }} end End point.
     * @returns {void}
     */
    add(attributes, start, end) {
        if (
            attributes !== this.#attributes ||
            this.#lines.length === mostJoinedLines
        ) {
            this.#finish()
            this.#attributes = attributes
        }
        this.#lines.push({ start, end })
    }

    /**
     * Adds finished markup of another object.
     * @param {string} markup SVG markup, empty for an invisible object.
     * @returns {void}
     */
    append(markup) {
        if (!markup) return
        this.#finish()
        this.#elements.push(markup)
    }

    /**
     * Returns the markup of everything that was added.
     * @returns {string}
     */
    toString() {
        this.#finish()
        return this.#elements.join('')
    }

    /**
     * Writes one line as an element.
     * @param {string} attributes Attributes of the line.
     * @param {{ x: number, y: number }} start Start point.
     * @param {{ x: number, y: number }} end End point.
     * @returns {string}
     */
    static single(attributes, start, end) {
        const { number } = PcbSvgJoinedLines
        return `<line ${attributes} x1="${number(start.x)}" y1="${number(start.y)}" x2="${number(end.x)}" y2="${number(end.y)}"/>`
    }

    /**
     * Formats a coordinate.
     * @param {number} value Coordinate.
     * @returns {string}
     */
    static number(value) {
        return SvgTextFormat.number(value, 4)
    }

    /**
     * Writes the lines collected so far.
     * @returns {void}
     */
    #finish() {
        const { number } = PcbSvgJoinedLines
        if (this.#lines.length === 1) {
            const [{ start, end }] = this.#lines
            this.#elements.push(
                PcbSvgJoinedLines.single(this.#attributes, start, end)
            )
        } else if (this.#lines.length) {
            const d = this.#lines
                .map(
                    ({ start, end }) =>
                        `M${number(start.x)} ${number(start.y)}L${number(end.x)} ${number(end.y)}`
                )
                .join('')
            this.#elements.push(
                `<path ${this.#attributes} d="${d}" fill="none"/>`
            )
        }
        this.#lines = []
    }
}
