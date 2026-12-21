// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

// KiCad stores the coordinates of a sheet as multiples of 100 nanometers.
const SMALLEST_STEP = 0.0001
// Wires of KiCad only meet pins on this grid.
const CONNECTION_GRID = 1.27

/**
 * Maps source schematic coordinates into KiCad schematic coordinates. KiCad
 * counts `y` down on sheets and up in symbols. The rows of a document count it
 * down or up, but always the same way.
 */
export class CircuitJsonKicadProjectSchematicTransform {
    #scale
    #offsetX
    #offsetY
    #ySign
    #outlinesAsStated

    /**
     * Creates a schematic transform.
     * @param {{ scale?: number, offsetX?: number, offsetY?: number, yAxis?: string, outlinesAsStated?: boolean }} [options] Transform options.
     */
    constructor(options = {}) {
        this.#scale = CircuitJsonKicadProjectSchematicTransform.validScale(
            options.scale
        )
        this.#offsetX = Utils.number(options.offsetX, 0)
        this.#offsetY = Utils.number(options.offsetY, 0)
        this.#ySign = options.yAxis === 'up' ? -1 : 1
        this.#outlinesAsStated = options.outlinesAsStated === true
    }

    /**
     * Builds a transform from an export context. It keeps the content of the
     * sheet in its place.
     * @param {object} context Export context.
     * @returns {CircuitJsonKicadProjectSchematicTransform}
     */
    static fromContext(context) {
        return new CircuitJsonKicadProjectSchematicTransform({
            scale: CircuitJsonKicadProjectSchematicTransform.scaleFromContext(
                context
            ),
            yAxis: context?.schematicYAxis,
            outlinesAsStated: context?.schematicOutlinesAsStated
        })
    }

    /**
     * Returns an identity transform.
     * @returns {CircuitJsonKicadProjectSchematicTransform}
     */
    static identity() {
        return new CircuitJsonKicadProjectSchematicTransform()
    }

    /**
     * Resolves a transform from context.
     * @param {object} context Export context.
     * @returns {CircuitJsonKicadProjectSchematicTransform}
     */
    static forContext(context) {
        return (
            context?.schematicTransform ||
            CircuitJsonKicadProjectSchematicTransform.identity()
        )
    }

    /**
     * Resolves the schematic scale factor from context.
     * @param {object} context Export context.
     * @returns {number}
     */
    static scaleFromContext(context) {
        return CircuitJsonKicadProjectSchematicTransform.validScale(
            context?.schematicScaleFactor
        )
    }

    /**
     * Resolves a positive finite scale factor.
     * @param {unknown} value Candidate scale.
     * @returns {number}
     */
    static validScale(value) {
        const scale = Utils.number(value, 1)
        return scale > 0 ? scale : 1
    }

    /**
     * Tells whether `y` counts down in the rows.
     * @returns {boolean}
     */
    get isYDown() {
        return this.#ySign > 0
    }

    /**
     * Tells whether the outline of an area ends at the last point of its row.
     * Other rows leave out the way back to the first point.
     * @returns {boolean}
     */
    get outlinesAsStated() {
        return this.#outlinesAsStated
    }

    /**
     * Returns the same transform with the content in the middle of a paper. It
     * moves by whole steps of the grid, so that pins stay where wires end.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Bounds of the content in the rows.
     * @param {{ width: number, height: number }} paper Size of the paper.
     * @returns {CircuitJsonKicadProjectSchematicTransform}
     */
    centered(bounds, paper) {
        const middle = this.pagePoint({
            x: (bounds.minX + bounds.maxX) / 2,
            y: (bounds.minY + bounds.maxY) / 2
        })
        return new CircuitJsonKicadProjectSchematicTransform({
            scale: this.#scale,
            yAxis: this.isYDown ? 'down' : 'up',
            outlinesAsStated: this.#outlinesAsStated,
            offsetX:
                this.#offsetX +
                CircuitJsonKicadProjectSchematicTransform.#onGrid(
                    paper.width / 2 - middle.x
                ),
            offsetY:
                this.#offsetY +
                CircuitJsonKicadProjectSchematicTransform.#onGrid(
                    paper.height / 2 - middle.y
                )
        })
    }

    /**
     * Maps a source point to KiCad page coordinates.
     * @param {{ x: number, y: number }} point Source point.
     * @returns {{ x: number, y: number }}
     */
    pagePoint(point) {
        return {
            x: CircuitJsonKicadProjectSchematicTransform.#place(
                point.x * this.#scale + this.#offsetX
            ),
            y: CircuitJsonKicadProjectSchematicTransform.#place(
                point.y * this.#scale * this.#ySign + this.#offsetY
            )
        }
    }

    /**
     * Maps a source point into symbol-local KiCad coordinates. KiCad adds them
     * to the place of the symbol and connects a wire only where both agree, so
     * they are the difference of two places on the sheet.
     * @param {{ x: number, y: number }} center Source symbol center.
     * @param {{ x: number, y: number }} point Source point.
     * @returns {{ x: number, y: number }}
     */
    localPoint(center, point) {
        const origin = this.pagePoint(center)
        const target = this.pagePoint(point)
        return {
            x: CircuitJsonKicadProjectSchematicTransform.#place(
                target.x - origin.x
            ),
            y: CircuitJsonKicadProjectSchematicTransform.#place(
                origin.y - target.y
            )
        }
    }

    /**
     * Maps a point of a placed symbol to KiCad page coordinates. KiCad turns
     * symbols counter-clockwise.
     * @param {{ x: number, y: number }} place Place of the symbol in the source.
     * @param {number} rotation Rotation of the symbol in degrees.
     * @param {{ x: number, y: number }} local Symbol-local KiCad point.
     * @returns {{ x: number, y: number }}
     */
    placedPoint(place, rotation, local) {
        const origin = this.pagePoint(place)
        const angle = (Utils.number(rotation, 0) * Math.PI) / 180
        const cosine = Math.cos(angle)
        const sine = Math.sin(angle)
        return {
            x: CircuitJsonKicadProjectSchematicTransform.#place(
                origin.x + local.x * cosine - local.y * sine
            ),
            y: CircuitJsonKicadProjectSchematicTransform.#place(
                origin.y - local.x * sine - local.y * cosine
            )
        }
    }

    /**
     * Scales a source length.
     * @param {unknown} value Candidate length.
     * @param {number} [fallback] Fallback length.
     * @returns {number}
     */
    length(value, fallback = 0) {
        return Utils.round(Utils.number(value, fallback) * this.#scale)
    }

    /**
     * Maps source bounds to KiCad page coordinates.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number }} bounds Source bounds.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    pageBounds(bounds) {
        const first = this.pagePoint({ x: bounds.minX, y: bounds.minY })
        const second = this.pagePoint({ x: bounds.maxX, y: bounds.maxY })
        return {
            minX: Math.min(first.x, second.x),
            minY: Math.min(first.y, second.y),
            maxX: Math.max(first.x, second.x),
            maxY: Math.max(first.y, second.y)
        }
    }

    /**
     * Rounds a distance to the grid that pins and wires meet on.
     * @param {number} value Distance in millimeters.
     * @returns {number}
     */
    static #onGrid(value) {
        return Math.round(value / CONNECTION_GRID) * CONNECTION_GRID
    }

    /**
     * Rounds a coordinate to the steps in which KiCad stores a sheet.
     * @param {number} value Coordinate in millimeters.
     * @returns {number}
     */
    static #place(value) {
        const rounded = Math.round(value / SMALLEST_STEP) * SMALLEST_STEP
        return Utils.round(rounded)
    }
}
