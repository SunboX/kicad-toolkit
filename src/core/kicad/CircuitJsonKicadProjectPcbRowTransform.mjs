// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const ANGLE_KEYS = new Set([
    'angle',
    'ccw_rotation',
    'hole_ccw_rotation',
    'rect_ccw_rotation',
    'rotation'
])
const LAYER_KEYS = new Set([
    'layer',
    'layers',
    'side',
    'source_layer',
    'source_layers'
])
const NUMBERED_POINTS = [
    ['x1', 'y1'],
    ['x2', 'y2']
]
const OPPOSITE_SIDES = new Map([
    ['top', 'bottom'],
    ['bottom', 'top'],
    ['F', 'B'],
    ['B', 'F']
])

/**
 * Moves PCB rows: shifts them to an origin, turns them, and mirrors them.
 *
 * Every row type names its places in its own fields. A place is a pair of `x`
 * and `y` wherever it stands, so the fields need no list of row types. Places,
 * angles, and scales of a 3D model count in the frame of the model and stay.
 */
export class CircuitJsonKicadProjectPcbRowTransform {
    #origin
    #cos
    #sin
    #turn
    #mirrorsY
    #swapsSides
    #angle

    /**
     * Creates one movement. It shifts first, then turns, then mirrors.
     * @param {{ origin?: { x: number, y: number }, turn?: number, mirrorsY?: boolean, swapsSides?: boolean, angle?: (value: number, row: object) => number }} [options] Movement: point that becomes the origin, counter-clockwise turn in degrees, whether `y` changes its sign, whether top and bottom change places, and the way angles change.
     */
    constructor(options = {}) {
        this.#origin = options.origin || { x: 0, y: 0 }
        this.#turn = options.turn || 0
        const radians = (this.#turn * Math.PI) / 180
        this.#cos = Math.cos(radians)
        this.#sin = Math.sin(radians)
        this.#mirrorsY = options.mirrorsY === true
        this.#swapsSides = options.swapsSides === true
        this.#angle = options.angle || ((value) => value)
    }

    /**
     * Returns a degree value between zero and a full turn.
     * @param {number} value Angle in degrees.
     * @returns {number}
     */
    static fullTurn(value) {
        return Utils.round(((value % 360) + 360) % 360)
    }

    /**
     * Returns a moved copy of one row.
     * @param {object} row PCB row.
     * @returns {object}
     */
    apply(row) {
        const moved = this.#object(row, row)
        // Sides of a rectangle follow the axes unless the row states an angle.
        if (
            this.#turn &&
            /_(?:rect|pill|keepout)$/u.test(Utils.text(row.type)) &&
            row.rotation === undefined &&
            row.ccw_rotation === undefined
        ) {
            moved.ccw_rotation = this.#angle(0, row)
        }
        if (this.#swapsSides && row.type.endsWith('_text')) {
            const field =
                row.type === 'pcb_note_text'
                    ? 'is_mirrored_from_top_view'
                    : 'is_mirrored'
            if (typeof row[field] === 'boolean') moved[field] = !row[field]
        }
        return moved
    }

    /**
     * Moves one place.
     * @param {number} x Horizontal position.
     * @param {number} y Vertical position.
     * @returns {{ x: number, y: number }}
     */
    point(x, y) {
        return this.vector(x - this.#origin.x, y - this.#origin.y)
    }

    /**
     * Turns and mirrors one distance.
     * @param {number} x Horizontal distance.
     * @param {number} y Vertical distance.
     * @returns {{ x: number, y: number }}
     */
    vector(x, y) {
        const turnedY = x * this.#sin + y * this.#cos
        return {
            x: Utils.round(x * this.#cos - y * this.#sin),
            y: Utils.round(this.#mirrorsY ? -turnedY : turnedY)
        }
    }

    /**
     * Moves the places inside of one object.
     * @param {object} source Object of a row.
     * @param {object} row Row that holds the object.
     * @returns {object}
     */
    #object(source, row) {
        const moved = {}
        for (const [key, value] of Object.entries(source)) {
            moved[key] = this.#value(key, value, row)
        }
        this.#pair(source, moved, 'x', 'y', (x, y) => this.point(x, y))
        for (const [xKey, yKey] of NUMBERED_POINTS) {
            this.#pair(source, moved, xKey, yKey, (x, y) => this.point(x, y))
        }
        if (
            source.hole_offset_x !== undefined ||
            source.hole_offset_y !== undefined
        ) {
            const offset = this.vector(
                Utils.number(source.hole_offset_x, 0),
                Utils.number(source.hole_offset_y, 0)
            )
            moved.hole_offset_x = offset.x
            moved.hole_offset_y = offset.y
        }
        if (this.#mirrorsY && Number.isFinite(source.bulge)) {
            moved.bulge = -source.bulge
        }
        return moved
    }

    /**
     * Moves one field value.
     * @param {string} key Field name.
     * @param {unknown} value Field value.
     * @param {object} row Row that holds the field.
     * @returns {unknown}
     */
    #value(key, value, row) {
        if (key === 'scale' || key.startsWith('model_')) return value
        if (LAYER_KEYS.has(key)) {
            return this.#swapsSides ? this.#oppositeLayer(value) : value
        }
        if (ANGLE_KEYS.has(key)) return this.#angleValue(value, row)
        // The outline of a drilled pad counts from the place of the pad.
        if (key === 'pad_outline' && Array.isArray(value)) {
            return value.map((point) => ({
                ...point,
                ...this.vector(
                    Utils.number(point?.x, 0),
                    Utils.number(point?.y, 0)
                )
            }))
        }
        if (Array.isArray(value)) {
            return value.map((entry) => this.#value('', entry, row))
        }
        return value && typeof value === 'object'
            ? this.#object(value, row)
            : value
    }

    /**
     * Changes one angle. A 3D row turns about three axes, and only the one
     * that stands on the board belongs to the drawing.
     * @param {unknown} value Angle, or angles about three axes.
     * @param {object} row Row that holds the angle.
     * @returns {unknown}
     */
    #angleValue(value, row) {
        if (value && typeof value === 'object') {
            return value.z === undefined
                ? value
                : { ...value, z: this.#angleValue(value.z, row) }
        }
        const angle = Utils.number(value, NaN)
        return Number.isFinite(angle) ? this.#angle(angle, row) : value
    }

    /**
     * Replaces one pair of coordinates when both are stated.
     * @param {object} source Source object.
     * @param {object} moved Object that receives the result.
     * @param {string} xKey Field of the horizontal position.
     * @param {string} yKey Field of the vertical position.
     * @param {(x: number, y: number) => { x: number, y: number }} move Movement.
     * @returns {void}
     */
    #pair(source, moved, xKey, yKey, move) {
        const x = Utils.number(source[xKey], NaN)
        const y = Utils.number(source[yKey], NaN)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return
        const point = move(x, y)
        moved[xKey] = point.x
        moved[yKey] = point.y
    }

    /**
     * Names the layer on the other side of the board.
     * @param {unknown} value Layer, list of layers, or layer object.
     * @returns {unknown}
     */
    #oppositeLayer(value) {
        if (Array.isArray(value)) {
            return value.map((entry) => this.#oppositeLayer(entry))
        }
        if (value && typeof value === 'object') {
            return { ...value, name: this.#oppositeLayer(value.name) }
        }
        return typeof value === 'string'
            ? value.replace(
                  /^(?:top|bottom|[FB](?=\.))/u,
                  (side) => OPPOSITE_SIDES.get(side) || side
              )
            : value
    }
}
