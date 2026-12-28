// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadBoardEdge } from '../core/kicad/KicadBoardEdge.mjs'
import { KicadBoardPieces } from '../core/kicad/KicadBoardPieces.mjs'
import { KicadContour } from '../core/kicad/KicadContour.mjs'

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ points: Point[], bounds: object, contour: object }} Way Points along a contour of the edge.
 */

/**
 * Finds the areas that the fill rule `evenodd` gets wrong.
 *
 * The rule takes every contour within a board as a cutout and every other one
 * as a board. That fails for a slot across an edge, for cutouts that overlap,
 * and for a hole beside the board. Drawing the outline of such an area once
 * more turns the fill around there. It only runs along lines that are drawn
 * anyway, so no line is added.
 */
export class PcbSvgBoardGaps {
    /** Distance in millimeters at which both sides of a line are compared. */
    static #SIDE_MM = 0.001

    /** Digits after the point that tell places apart. */
    static #DIGITS = 5

    /**
     * Lists the outlines of these areas.
     * @param {object[]} contours Contours of the edge, the largest one first.
     * @returns {{ contours: object[], loops: Point[][] }} Whole contours, and outlines along parts of several ones.
     */
    static of(contours) {
        const ways = contours
            .filter(({ area }) => area > 0)
            .map((contour) => {
                const outlined = KicadBoardEdge.outlined(contour)
                const bounds = KicadContour.bounds(outlined.points)
                return { ...outlined, bounds, contour }
            })
        const pieces = KicadBoardPieces.of(ways)
        const isWrong = (point) =>
            PcbSvgBoardGaps.#isFilled(ways, point) !==
            PcbSvgBoardGaps.#isBoard(pieces, point)

        const whole = []
        const parts = new Map()
        for (const way of ways) {
            const lines = PcbSvgBoardGaps.#lines(way, ways)
            if (!lines) {
                const [start, end] = PcbSvgBoardGaps.#longest(way.points)
                if (PcbSvgBoardGaps.#isBorder(start, end, isWrong)) {
                    whole.push(way.contour)
                }
                continue
            }
            for (const [start, end] of lines) {
                // Contours that share an edge draw it once here.
                const key = [start, end]
                    .map(PcbSvgBoardGaps.#key)
                    .sort()
                    .join(' ')
                if (
                    !parts.has(key) &&
                    PcbSvgBoardGaps.#isBorder(start, end, isWrong)
                ) {
                    parts.set(key, [start, end])
                }
            }
        }
        return {
            contours: whole,
            loops: PcbSvgBoardGaps.#loops([...parts.values()])
        }
    }

    /**
     * Splits a contour where it meets others.
     * @param {Way} way Contour.
     * @param {Way[]} ways All contours.
     * @returns {Point[][] | null} Lines, or null when it meets no other one.
     */
    static #lines({ points, bounds, contour }, ways) {
        // Contours that meet have lines close to each other's bounds.
        const near = ways.flatMap((other) =>
            other.contour !== contour &&
            KicadContour.overlap(bounds, other.bounds) &&
            KicadContour.lines(points, other.bounds).length
                ? KicadContour.lines(other.points, bounds)
                : []
        )
        if (!near.length) return null

        let isMet = false
        const lines = []
        for (let index = 1; index < points.length; index += 1) {
            const [start, end] = [points[index - 1], points[index]]
            const stops = KicadContour.crossings(start, end, near)
            isMet ||= stops.length > 0 || KicadContour.isOnEdge(start, near)
            const places = [
                start,
                ...stops.map((part) => ({
                    x: start.x + (end.x - start.x) * part,
                    y: start.y + (end.y - start.y) * part
                })),
                end
            ]
            for (let stop = 1; stop < places.length; stop += 1) {
                const line = [places[stop - 1], places[stop]]
                const [from, to] = line.map(PcbSvgBoardGaps.#key)
                if (from !== to) lines.push(line)
            }
        }
        return isMet ? lines : null
    }

    /**
     * Tells whether a line has a wrong fill on one side only.
     * @param {Point} start Start of the line.
     * @param {Point} end End of the line.
     * @param {(point: Point) => boolean} isWrong Tells whether the fill is wrong at a point.
     * @returns {boolean}
     */
    static #isBorder(start, end, isWrong) {
        const [dx, dy] = [end.x - start.x, end.y - start.y]
        const share = PcbSvgBoardGaps.#SIDE_MM / Math.hypot(dx, dy)
        const [left, right] = [share, -share].map((side) =>
            isWrong({
                x: (start.x + end.x) / 2 - dy * side,
                y: (start.y + end.y) / 2 + dx * side
            })
        )
        return left !== right
    }

    /**
     * Joins lines that meet at their ends into loops.
     * @param {Point[][]} lines Lines. An even number of them meets at each end.
     * @returns {Point[][]} Points of each loop.
     */
    static #loops(lines) {
        const ends = new Map()
        for (const line of lines) {
            for (const point of line) {
                const key = PcbSvgBoardGaps.#key(point)
                if (!ends.has(key)) ends.set(key, [])
                ends.get(key).push(line)
            }
        }
        const used = new Set()
        return lines.flatMap((first) => {
            if (used.has(first)) return []
            used.add(first)
            const loop = [...first]
            const start = PcbSvgBoardGaps.#key(first[0])
            let place = PcbSvgBoardGaps.#key(first[1])
            while (place !== start) {
                const next = ends.get(place).find((line) => !used.has(line))
                if (!next) break
                used.add(next)
                const point =
                    PcbSvgBoardGaps.#key(next[0]) === place ? next[1] : next[0]
                loop.push(point)
                place = PcbSvgBoardGaps.#key(point)
            }
            return [loop]
        })
    }

    /**
     * Tells whether the fill rule fills a point.
     * @param {Way[]} ways All contours.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static #isFilled(ways, point) {
        return (
            ways.filter((way) => PcbSvgBoardGaps.#surrounds(way, point))
                .length %
                2 ===
            1
        )
    }

    /**
     * Tells whether there is board at a point.
     * @param {{ outline: Way, cutouts: Way[] }[]} pieces Boards.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static #isBoard(pieces, point) {
        return pieces.some(
            ({ outline, cutouts }) =>
                PcbSvgBoardGaps.#surrounds(outline, point) &&
                !cutouts.some((cutout) =>
                    PcbSvgBoardGaps.#surrounds(cutout, point)
                )
        )
    }

    /**
     * Tells whether a contour surrounds a point.
     * @param {Way} way Contour.
     * @param {Point} point Point.
     * @returns {boolean}
     */
    static #surrounds({ points, bounds }, point) {
        return (
            point.x >= bounds.minX &&
            point.x <= bounds.maxX &&
            point.y >= bounds.minY &&
            point.y <= bounds.maxY &&
            KicadContour.contains(points, point)
        )
    }

    /**
     * Returns the longest line of a contour.
     * @param {Point[]} points Points.
     * @returns {Point[]} Start and end.
     */
    static #longest(points) {
        let best = [points[0], points[1]]
        let length = 0
        for (let index = 1; index < points.length; index += 1) {
            const [start, end] = [points[index - 1], points[index]]
            const own = Math.hypot(end.x - start.x, end.y - start.y)
            if (own > length) [best, length] = [[start, end], own]
        }
        return best
    }

    /**
     * Names a place, so that ends which meet have the same name.
     * @param {Point} point Point.
     * @returns {string}
     */
    static #key({ x, y }) {
        return [x, y]
            .map((value) => (value + 0).toFixed(PcbSvgBoardGaps.#DIGITS))
            .join(',')
    }
}
