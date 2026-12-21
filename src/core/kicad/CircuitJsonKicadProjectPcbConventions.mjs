// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbRowTransform as RowTransform } from './CircuitJsonKicadProjectPcbRowTransform.mjs'
import { CircuitJsonKicadProjectSoftware as Software } from './CircuitJsonKicadProjectSoftware.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const PLACED_TYPES = new Set(['pcb_component', 'cad_component'])

/**
 * Brings the PCB rows of a document into the frame of CircuitJSON, which all
 * board builders read: `y` points up, angles count counter-clockwise as seen
 * from the top, and the outline of a drilled pad counts from its place.
 *
 * tscircuit writes this frame, and the rows of unknown software are read the
 * same way. The rows of the ECAD toolkits keep the places of their files, whose
 * `y` points down, and count angles as their drawings turn them.
 */
export class CircuitJsonKicadProjectPcbConventions {
    /**
     * Returns the rows of a document in the frame of CircuitJSON.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {object[]}
     */
    static canonicalRows(elements) {
        const software = Software.known(elements)
        const angle =
            software === 'kicad'
                ? CircuitJsonKicadProjectPcbConventions.#kicadAngle(elements)
                : software === 'altium'
                  ? CircuitJsonKicadProjectPcbConventions.#altiumAngle
                  : null
        if (!angle) return elements

        // Rows of older Altium documents name the top for every surface pad.
        const isSideOpen =
            software === 'altium' &&
            !elements.some(
                (element) =>
                    element?.type === 'pcb_smtpad' &&
                    CircuitJsonKicadProjectPcbConventions.#isBottom(element)
            )
        const bottomParts = isSideOpen
            ? CircuitJsonKicadProjectPcbConventions.#bottomParts(elements)
            : new Set()
        const transform = new RowTransform({ mirrorsY: true, angle })
        return elements.map((element) => {
            if (!CircuitJsonKicadProjectPcbConventions.#isPcbRow(element)) {
                return element
            }
            const moved = transform.apply(
                CircuitJsonKicadProjectPcbConventions.#localOutline(element)
            )
            return moved.type === 'pcb_smtpad' &&
                bottomParts.has(Utils.text(moved.pcb_component_id))
                ? { ...moved, layer: 'bottom' }
                : moved
        })
    }

    /**
     * Returns how angles in rows of KiCad files change. A part keeps the angle
     * of its file. Pads of a part on the bottom and texts on the bottom count
     * clockwise, because they are drawn mirrored.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {(value: number, row: object) => number}
     */
    static #kicadAngle(elements) {
        const bottomParts =
            CircuitJsonKicadProjectPcbConventions.#bottomParts(elements)
        return (value, row) => {
            if (PLACED_TYPES.has(row.type)) return value
            const isClockwise = row.type.endsWith('_text')
                ? CircuitJsonKicadProjectPcbConventions.#isBottom(row)
                : bottomParts.has(Utils.text(row.pcb_component_id))
            return isClockwise ? RowTransform.fullTurn(-value) : value
        }
    }

    /**
     * Collects the parts on the bottom of the board.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {Set<string>} Ids of the parts.
     */
    static #bottomParts(elements) {
        return new Set(
            elements
                .filter(
                    (element) =>
                        element?.type === 'pcb_component' &&
                        CircuitJsonKicadProjectPcbConventions.#isBottom(element)
                )
                .map((element) => Utils.text(element.pcb_component_id))
        )
    }

    /**
     * Changes one angle in rows of Altium files, which count clockwise.
     * @param {number} value Angle in degrees.
     * @returns {number}
     */
    static #altiumAngle(value) {
        return RowTransform.fullTurn(-value)
    }

    /**
     * Lets the outline of a drilled pad count from the place of the pad. The
     * toolkits state it in places of the board.
     * @param {object} element PCB row.
     * @returns {object}
     */
    static #localOutline(element) {
        if (!Array.isArray(element.pad_outline)) return element
        const center = Utils.point(element) || { x: 0, y: 0 }
        return {
            ...element,
            pad_outline: element.pad_outline.map((point) => ({
                ...point,
                x: Utils.round(Utils.number(point?.x, 0) - center.x),
                y: Utils.round(Utils.number(point?.y, 0) - center.y)
            }))
        }
    }

    /**
     * Returns whether a row holds places of the board.
     * @param {object} element CircuitJSON row.
     * @returns {boolean}
     */
    static #isPcbRow(element) {
        const type = Utils.text(element?.type)
        return type.startsWith('pcb_') || type === 'cad_component'
    }

    /**
     * Returns whether a row lies on the bottom.
     * @param {object} element PCB row.
     * @returns {boolean}
     */
    static #isBottom(element) {
        return Utils.side(element.layer) === 'bottom'
    }
}
