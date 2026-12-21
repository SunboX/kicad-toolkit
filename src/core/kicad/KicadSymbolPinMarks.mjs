// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const RADIUS = 0.635
const REACH = 2 * RADIUS
const CROSS_REACH = 0.381

const INVERTED = Object.freeze(['inverted', 'inverted_clock'])
const CLOCKED = Object.freeze(['clock', 'inverted_clock', 'clock_low'])
const LOW_INPUTS = Object.freeze(['input_low', 'clock_low'])

/**
 * Describes the marks that KiCad draws at the pins of a symbol, such as the
 * circle of an inverted pin. Their size does not depend on the texts of a pin
 * or on its length.
 */
export class KicadSymbolPinMarks {
    /**
     * Returns the marks of one pin in the direction of a sheet, with `y`
     * pointing down.
     * @param {{ shape?: string, electricalType?: string }} pin Shape and electrical type of the pin.
     * @param {{ x: number, y: number }} body End of the pin at the body of the symbol.
     * @param {{ x: number, y: number }} connection End of the pin where a wire connects.
     * @param {{ x: number, y: number }} away Unit vector from the body to the connection.
     * @returns {{ start: { x: number, y: number }, circles: { center: { x: number, y: number }, radius: number }[], lines: { x: number, y: number }[][] }} Place where the line of the pin starts, and what lies beside it.
     */
    static of({ shape, electricalType }, body, connection, away) {
        // A place counted from the body: along the pin and across it.
        const at = (along, across = 0) => ({
            x: body.x + along * away.x + across * away.y,
            y: body.y + along * away.y + across * away.x
        })
        // Marks of active low pins rise to the top or to the left of the sheet.
        const raised = (along) => {
            const { x, y } = at(along)
            return away.x ? { x, y: y - REACH } : { x: x - REACH, y }
        }
        const isInverted = INVERTED.includes(shape)
        const isEdgeClock = shape === 'edge_clock_high'
        const lines = []

        if (CLOCKED.includes(shape)) {
            lines.push([at(0, RADIUS), at(-REACH), at(0, -RADIUS)])
        }
        if (isEdgeClock) {
            lines.push([at(0, RADIUS), at(REACH), at(0, -RADIUS)])
        }
        if (LOW_INPUTS.includes(shape)) {
            lines.push([at(REACH), raised(REACH), at(0)])
        }
        if (shape === 'output_low') {
            lines.push([raised(0), at(REACH)])
        }
        if (shape === 'non_logic') {
            lines.push(...KicadSymbolPinMarks.#cross(body, RADIUS))
        }
        if (electricalType === 'no_connect') {
            lines.push(...KicadSymbolPinMarks.#cross(connection, CROSS_REACH))
        }
        return {
            start: at(isInverted || isEdgeClock ? REACH : 0),
            circles: isInverted ? [{ center: at(RADIUS), radius: RADIUS }] : [],
            lines
        }
    }

    /**
     * Returns the two lines of a cross.
     * @param {{ x: number, y: number }} center Center of the cross.
     * @param {number} reach Distance of the ends from the center on each axis.
     * @returns {{ x: number, y: number }[][]}
     */
    static #cross({ x, y }, reach) {
        return [reach, -reach].map((rise) => [
            { x: x - reach, y: y - rise },
            { x: x + reach, y: y + rise }
        ])
    }
}

Object.freeze(KicadSymbolPinMarks.prototype)
Object.freeze(KicadSymbolPinMarks)
