// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const GRID = 1.27
const GAP = 5.08
// Width of a sheet and of a row of units compared with the height.
const SHEET_RATIO = 1.5
const UNIT_ROW_RATIO = 10

/**
 * Places the symbols of one library side by side on their preview sheet, and
 * the units of one symbol side by side in a row.
 */
export class CircuitJsonSchematicSymbolPreviewLayout {
    /**
     * Returns the place of a library point on the preview sheet. A symbol
     * library counts y upwards, a sheet counts it downwards.
     * @param {{ x?: unknown, y?: unknown } | undefined} point Point in library coordinates.
     * @returns {{ x: number, y: number }}
     */
    static point(point) {
        const { x, y } = Primitives.point(point?.x, point?.y)
        // Adding to zero and subtracting from it leave no negative zero.
        return { x: 0 + x, y: 0 - y }
    }

    /**
     * Returns the rotation of a library text on the preview sheet. KiCad turns
     * texts counter-clockwise, a text row turns clockwise.
     * @param {unknown} angle Angle in the library in degrees.
     * @returns {number}
     */
    static rotation(angle) {
        return (360 - (Primitives.number(angle, 0) % 360)) % 360
    }

    /**
     * Returns the offset of every symbol. Symbols fill rows from the left, and
     * every row lies below the previous one. The first symbol keeps its
     * origin, and all offsets stay on the KiCad pin grid.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }[]} boxes Occupied area of every symbol in sheet direction.
     * @returns {{ x: number, y: number }[]}
     */
    static offsets(boxes) {
        return CircuitJsonSchematicSymbolPreviewLayout.#rows(boxes, SHEET_RATIO)
    }

    /**
     * Returns the offset of every unit of one symbol. They stand in one row,
     * and only a symbol with very many units needs more of them.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }[]} boxes Occupied area of every unit in sheet direction.
     * @returns {{ x: number, y: number }[]}
     */
    static unitOffsets(boxes) {
        return CircuitJsonSchematicSymbolPreviewLayout.#rows(
            boxes,
            UNIT_ROW_RATIO
        )
    }

    /**
     * Returns the area around several boxes at their places.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }[]} boxes Occupied areas.
     * @param {{ x: number, y: number }[]} offsets Offset of every box.
     * @returns {{ minX: number, maxX: number, minY: number, maxY: number }}
     */
    static around(boxes, offsets) {
        const edge = (side, axis, choose) =>
            boxes
                .map((box, index) => box[side] + offsets[index][axis])
                .reduce((outer, value) => choose(outer, value))
        return {
            minX: edge('minX', 'x', Math.min),
            maxX: edge('maxX', 'x', Math.max),
            minY: edge('minY', 'y', Math.min),
            maxY: edge('maxY', 'y', Math.max)
        }
    }

    /**
     * Fills rows with boxes until all of them together have about the wanted
     * ratio of width and height.
     * @param {{ minX: number, maxX: number, minY: number, maxY: number }[]} boxes Occupied areas.
     * @param {number} ratio Width compared with the height.
     * @returns {{ x: number, y: number }[]}
     */
    static #rows(boxes, ratio) {
        const area = boxes.reduce(
            (sum, box) =>
                sum + (box.maxX - box.minX + GAP) * (box.maxY - box.minY + GAP),
            0
        )
        const rowWidth = Math.sqrt(area * ratio)
        let left = boxes[0]?.minX ?? 0
        let top = boxes[0]?.minY ?? 0
        let bottom = top
        const start = left

        return boxes.map((box) => {
            const width = box.maxX - box.minX + GAP
            if (left > start && left + width > start + rowWidth) {
                left = start
                top = bottom + GAP
            }
            const offset = {
                x: CircuitJsonSchematicSymbolPreviewLayout.#onGrid(
                    left - box.minX
                ),
                y: CircuitJsonSchematicSymbolPreviewLayout.#onGrid(
                    top - box.minY
                )
            }
            left += width
            bottom = Math.max(bottom, box.maxY + offset.y)
            return offset
        })
    }

    /**
     * Returns one preview row at its place on the sheet.
     * @param {Record<string, any>} element CircuitJSON row around the origin of its symbol.
     * @param {{ x: number, y: number }} offset Symbol offset.
     * @returns {Record<string, any>}
     */
    static move(element, offset) {
        if (!offset.x && !offset.y) return element
        const moved = { ...element }
        const shift = (point) =>
            Primitives.point(point.x + offset.x, point.y + offset.y)
        for (const key of [
            'center',
            'origin',
            'position',
            'start',
            'mid',
            'end'
        ]) {
            if (moved[key]) moved[key] = shift(moved[key])
        }
        if (moved.points) moved.points = moved.points.map(shift)
        if (moved.type === 'schematic_line') {
            const from = shift({ x: moved.x1, y: moved.y1 })
            const to = shift({ x: moved.x2, y: moved.y2 })
            Object.assign(moved, { x1: from.x, y1: from.y, x2: to.x, y2: to.y })
        }
        return moved
    }

    /**
     * Rounds a distance to the pin grid.
     * @param {number} value Distance.
     * @returns {number}
     */
    static #onGrid(value) {
        return Number((Math.round(value / GRID) * GRID).toFixed(6))
    }
}

Object.freeze(CircuitJsonSchematicSymbolPreviewLayout.prototype)
Object.freeze(CircuitJsonSchematicSymbolPreviewLayout)
