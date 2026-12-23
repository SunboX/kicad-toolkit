// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const TOLERANCE = 1e-6
// Pads mostly sit on a grid of round numbers. Cells whose borders lie beside
// such numbers keep nearly every search within a single cell.
const CELL_SIZE = 0.1
const CELL_OFFSET = 0.0137

/**
 * Resolves Circuit JSON route endpoints against known PCB port placements.
 */
export class CircuitJsonRouteEndpointResolver {
    #cells = new Map()
    #portPlacements

    /**
     * Sorts port placements into cells, so that a search only looks at those
     * close to its point.
     * @param {object[]} portPlacements Port placements.
     */
    constructor(portPlacements) {
        this.#portPlacements = portPlacements
        for (const [index, placement] of portPlacements.entries()) {
            const x = CircuitJsonRouteEndpointResolver.#coordinate(
                placement.center?.x
            )
            const y = CircuitJsonRouteEndpointResolver.#coordinate(
                placement.center?.y
            )
            // A place that is no number is no place of any route.
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue
            this.#add(
                CircuitJsonRouteEndpointResolver.#cell(x),
                CircuitJsonRouteEndpointResolver.#cell(y),
                index
            )
        }
    }

    /**
     * Finds the first PCB port placement for one routed trace endpoint.
     * @param {{ x: number, y: number }} point Endpoint.
     * @param {string} layer Trace layer.
     * @param {string | undefined} sourceNetId Source net id.
     * @returns {object | undefined}
     */
    findPort(point, layer, sourceNetId) {
        const x = CircuitJsonRouteEndpointResolver.#coordinate(point?.x)
        const y = CircuitJsonRouteEndpointResolver.#coordinate(point?.y)
        const columns = CircuitJsonRouteEndpointResolver.#cellsAround(x)
        const rows = CircuitJsonRouteEndpointResolver.#cellsAround(y)
        let first = Infinity

        for (const column of columns) {
            const cells = this.#cells.get(column)
            if (!cells) continue
            for (const row of rows) {
                for (const index of cells.get(row) || []) {
                    if (index >= first) break
                    if (
                        CircuitJsonRouteEndpointResolver.#matches(
                            this.#portPlacements[index],
                            { x, y },
                            layer,
                            sourceNetId
                        )
                    ) {
                        first = index
                        break
                    }
                }
            }
        }

        return this.#portPlacements[first]
    }

    /**
     * Returns unique source port ids from optional port placements.
     * @param {(object | undefined)[]} portPlacements Port placements.
     * @returns {string[]}
     */
    static sourcePortIds(portPlacements) {
        return [
            ...new Set(
                portPlacements
                    .map((placement) => placement?.sourcePortId)
                    .filter(Boolean)
            )
        ]
    }

    /**
     * Notes one port placement in its cell.
     * @param {number} column Cell column.
     * @param {number} row Cell row.
     * @param {number} index Position of the port placement.
     * @returns {void}
     */
    #add(column, row, index) {
        if (!this.#cells.has(column)) this.#cells.set(column, new Map())
        const cells = this.#cells.get(column)
        if (!cells.has(row)) cells.set(row, [])
        cells.get(row).push(index)
    }

    /**
     * Returns true when a port placement takes one endpoint of a trace.
     * @param {object} placement Port placement.
     * @param {{ x: number, y: number }} point Endpoint.
     * @param {string} layer Trace layer.
     * @param {string | undefined} sourceNetId Source net id.
     * @returns {boolean}
     */
    static #matches(placement, point, layer, sourceNetId) {
        if (
            sourceNetId &&
            placement.sourceNetId &&
            placement.sourceNetId !== sourceNetId
        ) {
            return false
        }
        if (
            Array.isArray(placement.layers) &&
            placement.layers.length &&
            !placement.layers.includes(layer)
        ) {
            return false
        }

        return (
            CircuitJsonRouteEndpointResolver.#near(
                placement.center?.x,
                point.x
            ) &&
            CircuitJsonRouteEndpointResolver.#near(placement.center?.y, point.y)
        )
    }

    /**
     * Returns true when two coordinates describe the same place.
     * @param {unknown} first First coordinate.
     * @param {number} second Second coordinate.
     * @returns {boolean}
     */
    static #near(first, second) {
        return (
            Math.abs(
                CircuitJsonRouteEndpointResolver.#coordinate(first) - second
            ) < TOLERANCE
        )
    }

    /**
     * Reads one coordinate. A missing one counts as zero.
     * @param {unknown} value Coordinate candidate.
     * @returns {number}
     */
    static #coordinate(value) {
        return Number(value || 0)
    }

    /**
     * Returns the cell position of one coordinate.
     * @param {number} value Coordinate.
     * @returns {number}
     */
    static #cell(value) {
        return Math.floor((value + CELL_OFFSET) / CELL_SIZE)
    }

    /**
     * Returns the cell positions that hold every coordinate near another one.
     * @param {number} value Coordinate.
     * @returns {number[]}
     */
    static #cellsAround(value) {
        const first = CircuitJsonRouteEndpointResolver.#cell(
            value - 2 * TOLERANCE
        )
        const last = CircuitJsonRouteEndpointResolver.#cell(
            value + 2 * TOLERANCE
        )
        return first === last ? [first] : [first, last]
    }
}
