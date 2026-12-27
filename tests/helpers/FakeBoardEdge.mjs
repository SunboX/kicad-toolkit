// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadParser } from '../../src/legacy-parser.mjs'

/**
 * Writes made-up board edges and reads the drawn board.
 *
 * The reader follows the rules of SVG and shares no code with the renderer, so
 * a wrong arc or a filled cutout cannot pass unnoticed.
 */
export class FakeBoardEdge {
    /**
     * Writes a straight piece.
     * @param {number} x1 First X coordinate.
     * @param {number} y1 First Y coordinate.
     * @param {number} x2 Second X coordinate.
     * @param {number} y2 Second Y coordinate.
     * @returns {string}
     */
    static line(x1, y1, x2, y2) {
        return FakeBoardEdge.#shape(
            'line',
            `(start ${x1} ${y1}) (end ${x2} ${y2})`
        )
    }

    /**
     * Writes a round piece.
     * @param {number[]} start Start.
     * @param {number[]} mid Any point on the way.
     * @param {number[]} end End.
     * @returns {string}
     */
    static arc(start, mid, end) {
        return FakeBoardEdge.#shape(
            'arc',
            `(start ${start.join(' ')}) (mid ${mid.join(' ')}) (end ${end.join(' ')})`
        )
    }

    /**
     * Writes a cubic curve.
     * @param {number[][]} points Start, two control points, and end.
     * @returns {string}
     */
    static curve(points) {
        const places = points.map((point) => `(xy ${point.join(' ')})`)
        return FakeBoardEdge.#shape('curve', `(pts ${places.join(' ')})`)
    }

    /**
     * Writes a circle.
     * @param {number} x X coordinate of the center.
     * @param {number} y Y coordinate of the center.
     * @param {number} radius Radius.
     * @returns {string}
     */
    static circle(x, y, radius) {
        return FakeBoardEdge.#shape(
            'circle',
            `(center ${x} ${y}) (end ${x + radius} ${y})`
        )
    }

    /**
     * Writes a rectangle.
     * @param {number} x1 First X coordinate.
     * @param {number} y1 First Y coordinate.
     * @param {number} x2 Second X coordinate.
     * @param {number} y2 Second Y coordinate.
     * @param {number} [radius] Radius of the corners, or nothing for sharp ones.
     * @returns {string}
     */
    static rect(x1, y1, x2, y2, radius = 0) {
        return FakeBoardEdge.#shape(
            'rect',
            `(start ${x1} ${y1}) (end ${x2} ${y2})
                ${radius ? `(radius ${radius})` : ''}`
        )
    }

    /**
     * Writes the lines around a shape.
     * @param {number[][]} points Corners.
     * @param {number} [gap] Distance by which every line starts too far right.
     * @returns {string[]}
     */
    static ring(points, gap = 0) {
        return points.map(([x, y], index) =>
            FakeBoardEdge.line(
                x + gap,
                y,
                ...points[(index + 1) % points.length]
            )
        )
    }

    /**
     * Writes a slot of two lines and two half circles.
     * @param {number} x X coordinate of the center.
     * @param {number} y Y coordinate of the center.
     * @param {number} length Whole length.
     * @param {number} width Width.
     * @returns {string[]}
     */
    static slot(x, y, length, width) {
        const half = width / 2
        const [left, right] = [x - length / 2 + half, x + length / 2 - half]
        return [
            FakeBoardEdge.line(left, y - half, right, y - half),
            FakeBoardEdge.arc(
                [right, y - half],
                [right + half, y],
                [right, y + half]
            ),
            FakeBoardEdge.line(right, y + half, left, y + half),
            FakeBoardEdge.arc(
                [left, y + half],
                [left - half, y],
                [left, y - half]
            )
        ]
    }

    /**
     * Writes a part that cuts the board.
     * @param {string[]} rows Pieces of the edge, counted from the part.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @param {number} [turn] Angle in degrees.
     * @returns {string}
     */
    static part(rows, x, y, turn = 0) {
        return `(footprint "Made:Edge" (layer "F.Cu") (at ${x} ${y} ${turn})
            ${rows.join('\n').replaceAll('(gr_', '(fp_')})`
    }

    /**
     * Writes a text, a dimension, and an area on the layer of the edge. In
     * KiCad they do not cut the board.
     * @returns {string[]}
     */
    static notes() {
        const effects = '(effects (font (size 1 1) (thickness 0.15)))'
        return [
            `(gr_text "EDGE" (at 20 15) (layer "Edge.Cuts") ${effects})`,
            `(dimension (type aligned) (layer "Edge.Cuts")
                (pts (xy 5 5) (xy 60 5)) (height 5)
                (gr_text "55" (at 15 9) (layer "Edge.Cuts") ${effects})
                (format (units 2) (units_format 0) (precision 0))
                (style (thickness 0.1) (arrow_length 1.27)))`,
            `(zone (net 0) (net_name "") (layer "Edge.Cuts") (hatch edge 0.5)
                (polygon (pts (xy 5 15) (xy 70 15) (xy 70 25) (xy 5 25))))`
        ]
    }

    /**
     * Reads a board with the given edge.
     * @param {string[]} rows Pieces of the edge and other nodes.
     * @returns {object} Document model.
     */
    static document(rows) {
        return KicadParser.parseArrayBufferToRendererModel(
            'board.kicad_pcb',
            new TextEncoder().encode(
                `(kicad_pcb (version 20241229) ${rows.join('\n')})`
            ).buffer
        )
    }

    /**
     * Reads the drawn board.
     * @param {string} svg Drawing.
     * @returns {{ tags: string[], path: string, isBoard: (x: number, y: number) => boolean }} Elements of the board, path of the first one, and what is filled.
     */
    static drawn(svg) {
        const tags = [
            ...svg.matchAll(/<(?:path|rect) class="pcb-board"[^>]*>/gu)
        ].map(([tag]) => tag)
        const paths = tags
            .map((tag) => tag.match(/ d="([^"]*)"/u)?.[1])
            .filter(Boolean)
        return {
            tags,
            path: paths[0] || '',
            isBoard: (x, y) =>
                tags.some((tag, index) => {
                    const turns = FakeBoardEdge.#loops(paths[index] || '').map(
                        (loop) => FakeBoardEdge.#turnsAround(loop, x, y)
                    )
                    return tag.includes('fill-rule="evenodd"')
                        ? turns.filter((turn) => turn % 2).length % 2 === 1
                        : turns.reduce((sum, turn) => sum + turn, 0) !== 0
                })
        }
    }

    /**
     * Writes one shape on the layer of the edge.
     * @param {string} name Name of the shape.
     * @param {string} place Points of the shape.
     * @returns {string}
     */
    static #shape(name, place) {
        return `(gr_${name} ${place}
            (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))`
    }

    /**
     * Follows a path in short steps.
     * @param {string} path Path of absolute commands.
     * @returns {number[][][]}
     */
    static #loops(path) {
        const loops = []
        for (const [, command, text] of path.matchAll(
            /([MLACZ])([^MLACZ]*)/gu
        )) {
            const values = text.trim().split(/\s+/u).map(Number)
            const loop = command === 'M' ? [] : loops.at(-1)
            if (command === 'M') loops.push(loop)
            if (command === 'M' || command === 'L') loop.push(values)
            if (command === 'A')
                loop.push(...FakeBoardEdge.#arc(loop.at(-1), values))
            if (command === 'C')
                loop.push(...FakeBoardEdge.#curve(loop.at(-1), values))
        }
        return loops
    }

    /**
     * Follows an arc command, as the SVG specification describes it.
     * @param {number[]} start Start.
     * @param {number[]} values Values of the command.
     * @returns {number[][]}
     */
    static #arc([x1, y1], [size, , , isLarge, isSweep, x2, y2]) {
        const [dx, dy] = [(x1 - x2) / 2, (y1 - y2) / 2]
        const square = dx * dx + dy * dy
        const radius = Math.max(size, Math.sqrt(square))
        const offset =
            (isLarge === isSweep ? -1 : 1) *
            Math.sqrt(Math.max(0, radius * radius - square) / square)
        const [x, y] = [
            offset * dy + (x1 + x2) / 2,
            (y1 + y2) / 2 - offset * dx
        ]
        const from = Math.atan2(y1 - y, x1 - x)
        let turn = Math.atan2(y2 - y, x2 - x) - from
        if (isSweep && turn < 0) turn += 2 * Math.PI
        if (!isSweep && turn > 0) turn -= 2 * Math.PI
        return FakeBoardEdge.#steps((part) => [
            x + radius * Math.cos(from + turn * part),
            y + radius * Math.sin(from + turn * part)
        ])
    }

    /**
     * Follows a curve command.
     * @param {number[]} start Start.
     * @param {number[]} values Values of the command.
     * @returns {number[][]}
     */
    static #curve(start, [ax, ay, bx, by, x, y]) {
        const mix = (from, a, b, to, part) =>
            (1 - part) ** 3 * from +
            3 * (1 - part) ** 2 * part * a +
            3 * (1 - part) * part ** 2 * b +
            part ** 3 * to
        return FakeBoardEdge.#steps((part) => [
            mix(start[0], ax, bx, x, part),
            mix(start[1], ay, by, y, part)
        ])
    }

    /**
     * Lists points along a way.
     * @param {(part: number) => number[]} place Returns the point at a part of the way.
     * @returns {number[][]}
     */
    static #steps(place) {
        return Array.from({ length: 72 }, (_, index) => place((index + 1) / 72))
    }

    /**
     * Counts how often a loop runs around a point.
     * @param {number[][]} loop Points.
     * @param {number} x X coordinate.
     * @param {number} y Y coordinate.
     * @returns {number} Turns, negative against the clock.
     */
    static #turnsAround(loop, x, y) {
        return loop.reduce((turns, [x2, y2], index) => {
            const [x1, y1] = loop.at(index - 1)
            const isCrossed =
                y1 > y !== y2 > y && x < x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)
            return turns + (isCrossed ? (y2 > y1 ? 1 : -1) : 0)
        }, 0)
    }
}
