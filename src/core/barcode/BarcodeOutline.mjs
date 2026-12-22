// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Traces the outlines of the dark modules of a barcode. */
export class BarcodeOutline {
    /**
     * Traces the areas of a grid. Areas that touch at a corner stay apart.
     * @param {boolean[][]} rows Rows of modules, true for an area.
     * @param {number[]} xs Places of the lines between the columns.
     * @param {number[]} ys Places of the lines between the rows.
     * @returns {{ x: number, y: number }[][][]} Areas, each with its outline and its holes.
     */
    static areas(rows, xs, ys) {
        const labels = BarcodeOutline.#labels(rows)
        const edges = BarcodeOutline.#edges(labels)
        const areas = []
        for (const [start, first] of edges) {
            // A loop leaves the map with its first edge.
            if (!edges.has(start)) continue
            const corners = []
            let key = start
            while (edges.has(key)) {
                const edge = edges.get(key)
                edges.delete(key)
                corners.push(edge.from)
                key = edge.next()
            }
            const loop = corners.map(([column, row]) => ({
                x: xs[column],
                y: ys[row]
            }))
            const outline = BarcodeOutline.#withoutPlainCorners(loop)
            const area = (areas[first.label] ||= [])
            if (BarcodeOutline.#isOutside(corners)) area.unshift(outline)
            else area.push(outline)
        }
        return areas
    }

    /**
     * Numbers the areas of a grid.
     * @param {boolean[][]} rows Rows of modules.
     * @returns {(number | undefined)[][]} Number of the area of each module.
     */
    static #labels(rows) {
        const labels = rows.map((row) => new Array(row.length))
        let count = 0
        rows.forEach((row, y) =>
            row.forEach((isDark, x) => {
                if (!isDark || labels[y][x] !== undefined) return
                const open = [[x, y]]
                labels[y][x] = count
                while (open.length) {
                    const [column, line] = open.pop()
                    for (const [a, b] of [
                        [column + 1, line],
                        [column - 1, line],
                        [column, line + 1],
                        [column, line - 1]
                    ]) {
                        if (rows[b]?.[a] && labels[b][a] === undefined) {
                            labels[b][a] = count
                            open.push([a, b])
                        }
                    }
                }
                count += 1
            })
        )
        return labels
    }

    /**
     * Lists the sides between an area and its surroundings, in the direction
     * that has the area on the right.
     * @param {(number | undefined)[][]} labels Number of the area of each module.
     * @returns {Map<string, { label: number, from: number[], next: () => string }>} Sides by start, direction.
     */
    static #edges(labels) {
        const edges = new Map()
        labels.forEach((row, y) =>
            row.forEach((label, x) => {
                if (label === undefined) return
                const corners = [
                    [x, y],
                    [x + 1, y],
                    [x + 1, y + 1],
                    [x, y + 1]
                ]
                const neighbors = [
                    [x, y - 1],
                    [x + 1, y],
                    [x, y + 1],
                    [x - 1, y]
                ]
                neighbors.forEach(([column, line], direction) => {
                    if (labels[line]?.[column] !== undefined) return
                    const from = corners[direction]
                    const to = corners[(direction + 1) % 4]
                    edges.set([...from, direction].join(), {
                        label,
                        from,
                        // The sharpest turn to the right stays at one area.
                        next: () =>
                            [1, 0, 3]
                                .map((turn) =>
                                    [...to, (direction + turn) % 4].join()
                                )
                                .find((key) => edges.has(key)) || ''
                    })
                })
            })
        )
        return edges
    }

    /**
     * Returns whether a loop goes around an area and not around a hole in it.
     * @param {number[][]} corners Corners.
     * @returns {boolean}
     */
    static #isOutside(corners) {
        return (
            corners.reduce((sum, [x, y], index) => {
                const [nextX, nextY] = corners[(index + 1) % corners.length]
                return sum + x * nextY - nextX * y
            }, 0) > 0
        )
    }

    /**
     * Drops the points of an outline that lie on a straight side.
     * @param {{ x: number, y: number }[]} loop Outline.
     * @returns {{ x: number, y: number }[]}
     */
    static #withoutPlainCorners(loop) {
        return loop.filter((point, index) => {
            const before = loop.at(index - 1)
            const after = loop[(index + 1) % loop.length]
            return !(
                (before.x === point.x && point.x === after.x) ||
                (before.y === point.y && point.y === after.y)
            )
        })
    }
}
