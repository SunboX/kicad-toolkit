// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Angle between the line of an arrow and its two sides. */
const ARROW_ANGLE = (27.5 * Math.PI) / 180

/** Length of the line behind an arrow that points inwards, in arrows. */
const TAIL_LENGTH = 2

/** Share of the letters that the pen can be wide at most. */
const MAX_PEN = 0.25

const EMPTY = 1e-9

/**
 * A point in millimeters, y down.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * The text of a dimension.
 * @typedef {{ x: number, y: number, rotation: number, width: number, letterWidth: number, letterHeight: number, thickness: number }} DimensionText
 */

/**
 * Draws dimensions as KiCad does. Files state only the points that a dimension
 * measures and the place of its text.
 */
export class KicadPcbDimensionGeometry {
    /**
     * Lists the lines of a dimension.
     * @param {{ kind: string, points: Point[], height: number, isVertical: boolean, leaderLength: number, arrowLength: number, isInward: boolean, extensionHeight: number, extensionOffset: number, frame: 'none' | 'rectangle' | 'circle', text: DimensionText | null }} dimension Dimension.
     * @returns {Point[][]} Lines with two points or more.
     */
    static strokes(dimension) {
        const [start, end] = dimension.points
        if (!start || !end) return []
        switch (dimension.kind) {
            case 'center':
                return KicadPcbDimensionGeometry.#center(start, end)
            case 'leader':
                return KicadPcbDimensionGeometry.#leader(dimension)
            case 'radial':
                return KicadPcbDimensionGeometry.#radial(dimension)
            default:
                return KicadPcbDimensionGeometry.#linear(dimension)
        }
    }

    /**
     * Draws the cross of a center.
     * @param {Point} center Center.
     * @param {Point} end End of one line.
     * @returns {Point[][]}
     */
    static #center(center, end) {
        const [x, y] = [end.x - center.x, end.y - center.y]
        return [
            [
                { x: center.x - x, y: center.y - y },
                { x: center.x + x, y: center.y + y }
            ],
            [
                { x: center.x - y, y: center.y + x },
                { x: center.x + y, y: center.y - x }
            ]
        ]
    }

    /**
     * Draws a dimension between two points: the line with its arrows and the
     * lines that lead to it.
     * @param {object} dimension Dimension.
     * @returns {Point[][]}
     */
    static #linear(dimension) {
        const [start, end] = dimension.points
        const { height, extensionHeight, extensionOffset } = dimension
        let ends
        if (dimension.kind === 'orthogonal') {
            ends = dimension.isVertical
                ? [
                      { x: start.x + height, y: start.y },
                      { x: start.x + height, y: end.y }
                  ]
                : [
                      { x: start.x, y: start.y + height },
                      { x: end.x, y: start.y + height }
                  ]
        } else {
            const length = Math.hypot(end.x - start.x, end.y - start.y)
            if (length < EMPTY) return []
            const x = ((start.y - end.y) * height) / length
            const y = ((end.x - start.x) * height) / length
            ends = [start, end].map((point) => ({
                x: point.x + x,
                y: point.y + y
            }))
        }

        const extensions = [start, end].flatMap((point, index) => {
            const to = ends[index]
            const length = Math.hypot(to.x - point.x, to.y - point.y)
            if (length < EMPTY) return []
            const at = (distance) => ({
                x: point.x + ((to.x - point.x) * distance) / length,
                y: point.y + ((to.y - point.y) * distance) / length
            })
            return [[at(extensionOffset), at(length + extensionHeight)]]
        })
        return [
            ...extensions,
            ...KicadPcbDimensionGeometry.#lineBesideText(
                ends[0],
                ends[1],
                KicadPcbDimensionGeometry.#textFrame(dimension.text, -1)
            ),
            ...KicadPcbDimensionGeometry.#arrows(ends, dimension)
        ]
    }

    /**
     * Draws the arrows at both ends of a line.
     * @param {Point[]} ends Ends of the line.
     * @param {{ arrowLength: number, isInward: boolean }} dimension Dimension.
     * @returns {Point[][]}
     */
    static #arrows(ends, { arrowLength, isInward }) {
        const [start, end] = ends
        const angle = Math.atan2(end.y - start.y, end.x - start.x)
        return [
            [start, isInward ? angle + Math.PI : angle],
            [end, isInward ? angle : angle + Math.PI]
        ].flatMap(([point, direction]) => [
            ...(isInward
                ? [
                      [
                          point,
                          KicadPcbDimensionGeometry.#move(
                              point,
                              direction,
                              arrowLength * TAIL_LENGTH
                          )
                      ]
                  ]
                : []),
            ...KicadPcbDimensionGeometry.#arrow(point, direction, arrowLength)
        ])
    }

    /**
     * Draws the two sides of an arrow.
     * @param {Point} tip Tip.
     * @param {number} direction Angle from the tip to the line behind it.
     * @param {number} length Length of the sides.
     * @returns {Point[][]}
     */
    static #arrow(tip, direction, length) {
        return [ARROW_ANGLE, -ARROW_ANGLE].map((angle) => [
            tip,
            KicadPcbDimensionGeometry.#move(tip, direction + angle, length)
        ])
    }

    /**
     * Draws an arrow that leads to a text, which can have a frame.
     * @param {object} dimension Dimension.
     * @returns {Point[][]}
     */
    static #leader({ points, arrowLength, extensionOffset, frame, text }) {
        const [start, end] = points
        const direction = Math.atan2(end.y - start.y, end.x - start.x)
        const tip = KicadPcbDimensionGeometry.#move(
            start,
            direction,
            extensionOffset
        )
        const box = KicadPcbDimensionGeometry.#textFrame(text, 2)
        const arrow = [
            ...KicadPcbDimensionGeometry.#lineBesideText(tip, end, box),
            ...KicadPcbDimensionGeometry.#arrow(tip, direction, arrowLength)
        ]
        if (!box) return arrow

        if (frame === 'circle') {
            const radius =
                Math.hypot(box[1].x - box[0].x, box[1].y - box[0].y) / 2 -
                KicadPcbDimensionGeometry.#pen(text) / 2
            const distance = Math.hypot(text.x - end.x, text.y - end.y)
            const angle = Math.atan2(end.y - text.y, end.x - text.x)
            return [
                ...arrow,
                KicadPcbDimensionGeometry.#circle(text, radius),
                ...(distance > radius
                    ? [
                          [
                              end,
                              KicadPcbDimensionGeometry.#move(
                                  text,
                                  angle,
                                  radius
                              )
                          ]
                      ]
                    : [])
            ]
        }
        return [
            ...arrow,
            ...(frame === 'rectangle' ? [[...box, box[0]]] : []),
            ...KicadPcbDimensionGeometry.#lineBesideText(end, text, box)
        ]
    }

    /**
     * Draws the cross in the center of a radius and the arrow on the circle.
     * @param {object} dimension Dimension.
     * @returns {Point[][]}
     */
    static #radial({ points, arrowLength, leaderLength, text }) {
        const [center, end] = points
        const direction = Math.atan2(end.y - center.y, end.x - center.x)
        const knee = KicadPcbDimensionGeometry.#move(
            end,
            direction,
            leaderLength
        )
        const box = KicadPcbDimensionGeometry.#textFrame(text, 0)
        return [
            ...KicadPcbDimensionGeometry.#center(center, {
                x: center.x,
                y: center.y + arrowLength
            }),
            ...KicadPcbDimensionGeometry.#lineBesideText(end, knee, box),
            ...(box
                ? KicadPcbDimensionGeometry.#lineBesideText(knee, text, box)
                : []),
            ...KicadPcbDimensionGeometry.#arrow(end, direction, arrowLength)
        ]
    }

    /**
     * Moves a point.
     * @param {Point} point Point.
     * @param {number} angle Direction.
     * @param {number} distance Distance.
     * @returns {Point}
     */
    static #move(point, angle, distance) {
        return {
            x: point.x + Math.cos(angle) * distance,
            y: point.y + Math.sin(angle) * distance
        }
    }

    /**
     * Draws a circle as a closed line.
     * @param {Point} center Center.
     * @param {number} radius Radius.
     * @returns {Point[]}
     */
    static #circle(center, radius) {
        const count = 72
        return Array.from({ length: count + 1 }, (_, index) =>
            KicadPcbDimensionGeometry.#move(
                center,
                ((index % count) * 2 * Math.PI) / count,
                radius
            )
        )
    }

    /**
     * Resolves the width of the pen that writes a text.
     * @param {DimensionText} text Text.
     * @returns {number}
     */
    static #pen({ thickness, letterWidth, letterHeight }) {
        return Math.min(
            thickness,
            Math.min(letterWidth, letterHeight) * MAX_PEN
        )
    }

    /**
     * Builds the frame of a text that lines keep clear of.
     * @param {DimensionText | null} text Text.
     * @param {number} pens Free space above and below the text, in pens.
     * @returns {Point[] | null} Corners.
     */
    static #textFrame(text, pens) {
        if (!text || !text.width) return null
        const pen = KicadPcbDimensionGeometry.#pen(text)
        const width = text.width + 0.8 * text.letterWidth + 3 * pen
        const height = 1.17 * (text.letterHeight + 3 * pen) + 2 * pens * pen
        const angle = (-text.rotation * Math.PI) / 180
        return [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1]
        ].map(([sideX, sideY]) => {
            const [x, y] = [(sideX * width) / 2, (sideY * height) / 2]
            return {
                x: text.x + x * Math.cos(angle) - y * Math.sin(angle),
                y: text.y + x * Math.sin(angle) + y * Math.cos(angle)
            }
        })
    }

    /**
     * Cuts a line where it would cross a text.
     * @param {Point} start Start.
     * @param {Point} end End.
     * @param {Point[] | null} frame Corners of the text in order.
     * @returns {Point[][]} The parts outside of the frame.
     */
    static #lineBesideText(start, end, frame) {
        if (!frame) return [[start, end]]
        const [x, y] = [end.x - start.x, end.y - start.y]
        let [enter, leave] = [0, 1]
        for (const [index, corner] of frame.entries()) {
            const next = frame[(index + 1) % frame.length]
            const [sideX, sideY] = [next.x - corner.x, next.y - corner.y]
            // The frame lies on the right of its sides, as y points down.
            const inside =
                sideX * (start.y - corner.y) - sideY * (start.x - corner.x)
            const change = sideX * y - sideY * x
            if (Math.abs(change) < EMPTY) {
                if (inside < 0) return [[start, end]]
            } else if (change > 0) enter = Math.max(enter, -inside / change)
            else leave = Math.min(leave, -inside / change)
        }
        if (enter >= leave) return [[start, end]]
        const at = (share) => ({
            x: start.x + x * share,
            y: start.y + y * share
        })
        return [
            ...(enter > EMPTY ? [[start, at(enter)]] : []),
            ...(leave < 1 - EMPTY ? [[at(leave), end]] : [])
        ]
    }
}
