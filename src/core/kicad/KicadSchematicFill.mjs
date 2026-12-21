// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const HATCHES = new Set(['hatch', 'reverse_hatch', 'cross_hatch'])

/** Tells which areas of a sheet or a symbol KiCad fills, and with which color. */
export class KicadSchematicFill {
    /**
     * Checks whether KiCad fills the area of a shape.
     * @param {{ fill?: unknown, fillColor?: string, sourceType?: string, strokeColor?: string }} shape Shape row.
     * @returns {boolean}
     */
    static isFilled(shape) {
        return paintedType(shape) !== 'none'
    }

    /**
     * Resolves the color of a filled area.
     * @param {{ fill?: unknown, fillColor?: string, sourceType?: string, strokeColor?: string }} shape Shape row.
     * @param {{ stroke: string, layer: string, body?: string }} colors Color of the outline of the shape, color of its layer, and color of symbol bodies.
     * @returns {string | undefined} Nothing for an area that stays empty.
     */
    static color(shape, colors) {
        const type = paintedType(shape)
        if (type === 'none') return undefined
        if (shape.fillColor) return shape.fillColor
        if (type === 'outline') return colors.stroke
        // The file asks for a color of its own and names none. KiCad then takes
        // the color of the layer, also when the outline has another one.
        if (type === 'color') return colors.layer
        return colors.body
    }
}

/**
 * Resolves the fill type that covers the area of a shape. A hatch of KiCad 10
 * is made of lines and covers none. Rule areas have no color to fall back to,
 * so KiCad leaves them empty when the file names none.
 * @param {{ fill?: unknown, fillColor?: string, sourceType?: string, strokeColor?: string }} shape Shape row.
 * @returns {string}
 */
function paintedType(shape) {
    const type = String(shape.fill || 'none').toLowerCase()
    if (HATCHES.has(type)) return 'none'
    if (shape.sourceType !== 'rule_area') return type
    if (type === 'outline' && !shape.strokeColor) return 'none'
    if (type === 'color' && !shape.fillColor) return 'none'
    return type
}
