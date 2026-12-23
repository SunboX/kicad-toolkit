// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadStrokeFont } from '../../ui/KicadStrokeFont.mjs'

// KiCad derives a margin that a file does not state from the letters.
const DERIVED_MARGIN_RATIO = 0.75
// Words with the space after them, and further spaces. Spaces within braces of
// an overbar, a subscript, or a superscript do not end a word.
const PIECES = /((?:[~_^]\{[^}]*\}|[^ ])+) ?| /gu
const BRACED_WORD_WITH_SPACE = /[~_^]\{[^}]*\} $/u
// Lines that fill their frame stay whole, whatever the sums round to.
const TOLERANCE = 1e-6
const OPPOSITE_SIDES = { left: 'right', right: 'left' }

/**
 * Lays out the text of text boxes and table cells on boards as KiCad does,
 * which keeps margins to the frame and breaks the lines that are too long.
 */
export class KicadPcbTextBoxLayout {
    /**
     * Resolves the margin of files that state none.
     * @param {number} strokeWidth Width of the line of the frame.
     * @param {number} letterHeight Height of the letters.
     * @returns {number}
     */
    static derivedMargin(strokeWidth, letterHeight) {
        return strokeWidth / 2 + letterHeight * DERIVED_MARGIN_RATIO
    }

    /**
     * Resolves the anchor of the text and the width of its lines.
     * @param {{ points: { x: number, y: number }[], margins: { left: number, top: number, right: number, bottom: number }, strokeWidth: number }} box Frame of the text.
     * @param {{ angle: number, hAlign: string, vAlign: string, mirrored: boolean }} text Text, with its angle against the clock as seen from the top.
     * @returns {{ x: number, y: number, lineWidth: number }}
     */
    static place(box, text) {
        const { margins } = box
        if (!box.points.length) return { x: 0, y: 0, lineWidth: 0 }

        const angle = KicadPcbTextBoxLayout.#positiveAngle(text.angle)
        const corners = KicadPcbTextBoxLayout.#corners(box, angle)
        const side = text.mirrored
            ? (OPPOSITE_SIDES[text.hAlign] ?? text.hAlign)
            : text.hAlign
        const across = { left: 0, right: 1 }[side] ?? 0.5
        const down = { top: 0, bottom: 1 }[text.vAlign] ?? 0.5
        const inset = {
            x: { left: margins.left, right: -margins.right }[side] ?? 0,
            y: { top: margins.top, bottom: -margins.bottom }[text.vAlign] ?? 0
        }
        const turn = (angle * Math.PI) / 180
        const [first, second, , last] = corners

        return {
            x:
                first.x +
                (second.x - first.x) * across +
                (last.x - first.x) * down +
                inset.x * Math.cos(turn) +
                inset.y * Math.sin(turn),
            y:
                first.y +
                (second.y - first.y) * across +
                (last.y - first.y) * down -
                inset.x * Math.sin(turn) +
                inset.y * Math.cos(turn),
            lineWidth:
                Math.hypot(second.x - first.x, second.y - first.y) -
                // KiCad takes the other two margins unless the text is level.
                (angle % 180 === 0
                    ? margins.left + margins.right
                    : margins.top + margins.bottom)
        }
    }

    /**
     * Breaks the lines of a text that are wider than its frame. A word that is
     * too wide keeps a line of its own.
     * @param {string} value Text with its variables resolved.
     * @param {{ sizeX: number, sizeY: number, thickness: number, isPenDerived?: boolean }} font Letters of the text.
     * @param {number} lineWidth Width of the lines.
     * @returns {string}
     */
    static wrap(value, font, lineWidth) {
        // KiCad keeps room for the pen only if the text states one.
        const limit = lineWidth - (font.isPenDerived ? 0 : font.thickness)
        return value
            .split('\n')
            .map((line) => KicadPcbTextBoxLayout.#wrapLine(line, font, limit))
            .join('\n')
    }

    /**
     * Breaks one line. The spaces at a break are left out, but as in KiCad, a
     * break within several spaces may leave an empty line.
     * @param {string} line Line of the text.
     * @param {{ sizeX: number, sizeY: number }} font Letters of the text.
     * @param {number} limit Greatest width.
     * @returns {string}
     */
    static #wrapLine(line, font, limit) {
        const space = KicadPcbTextBoxLayout.#width(' ', font)
        let text = ''
        let width = 0
        let spaces = ''
        let isAtBreak = false
        for (const [piece, word] of line.matchAll(PIECES)) {
            const wordWidth = word
                ? KicadPcbTextBoxLayout.#width(word, font)
                : space
            // KiCad counts the space after closed braces twice.
            const pieceWidth =
                wordWidth + (BRACED_WORD_WITH_SPACE.test(piece) ? space : 0)
            const nextWidth = width + spaces.length * space + pieceWidth
            if (spaces && nextWidth > limit + TOLERANCE) {
                text += '\n'
                width = 0
                spaces = ''
                isAtBreak = true
            }
            if (word) {
                if (isAtBreak) spaces = ''
                isAtBreak = false
                text += spaces + word
                width += spaces.length * space + pieceWidth
                spaces = piece.endsWith(' ') ? ' ' : ''
            } else {
                spaces += ' '
            }
        }
        return text
    }

    /**
     * Puts the corners of the frame in the order the text reads: the start and
     * the end of its first line, then the end and the start of its last one.
     * @param {{ points: { x: number, y: number }[], strokeWidth: number }} box Frame of the text.
     * @param {number} angle Angle from 0 to below 360 degrees.
     * @returns {{ x: number, y: number }[]}
     */
    static #corners({ points, strokeWidth }, angle) {
        const quarter = Math.floor(angle / 90)
        const [left, right] = KicadPcbTextBoxLayout.#extremes(points, 'x')
        const [top, bottom] = KicadPcbTextBoxLayout.#extremes(points, 'y')
        if (angle % 90) {
            return KicadPcbTextBoxLayout.#turned(
                [left, top, right, bottom],
                quarter
            )
        }

        // Frames along the axes count with the line that KiCad draws them with.
        const reach = strokeWidth / 2
        const x = [left.x - reach, right.x + reach]
        const y = [top.y - reach, bottom.y + reach]
        return KicadPcbTextBoxLayout.#turned(
            [
                { x: x[0], y: y[0] },
                { x: x[1], y: y[0] },
                { x: x[1], y: y[1] },
                { x: x[0], y: y[1] }
            ],
            quarter
        )
    }

    /**
     * Starts a ring of corners as many corners earlier as the text has quarter
     * turns against the clock.
     * @param {{ x: number, y: number }[]} corners Corners with the clock.
     * @param {number} quarter Quarter turns.
     * @returns {{ x: number, y: number }[]}
     */
    static #turned(corners, quarter) {
        return corners.map((_, index) => corners[(index + 4 - quarter) % 4])
    }

    /**
     * Finds the points that lie farthest out along one axis.
     * @param {{ x: number, y: number }[]} points Points.
     * @param {'x' | 'y'} axis Axis.
     * @returns {{ x: number, y: number }[]} Point with the least and the greatest value.
     */
    static #extremes(points, axis) {
        return points.reduce(
            ([least, greatest], point) => [
                point[axis] < least[axis] ? point : least,
                point[axis] > greatest[axis] ? point : greatest
            ],
            [points[0], points[0]]
        )
    }

    /**
     * Brings an angle into the range from 0 to below 360 degrees.
     * @param {number} angle Angle in degrees.
     * @returns {number}
     */
    static #positiveAngle(angle) {
        return (((Number(angle) || 0) % 360) + 360) % 360
    }

    /**
     * Measures a word in the letters of KiCad.
     * @param {string} word Word.
     * @param {{ sizeX: number, sizeY: number }} font Letters of the text.
     * @returns {number}
     */
    static #width(word, { sizeX, sizeY }) {
        return KicadStrokeFont.layoutLine(word, { x: 0, y: 0, sizeX, sizeY })
            .width
    }
}

Object.freeze(KicadPcbTextBoxLayout.prototype)
Object.freeze(KicadPcbTextBoxLayout)
