// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSchematicFill } from '../core/kicad/KicadSchematicFill.mjs'

const wireColor = 'var(--schematic-default-ink-color)'
const symbolColor = 'var(--schematic-power-color)'
const sheetGraphicColor = 'var(--schematic-accent-ink-color)'
const labelColor = 'var(--schematic-text-color)'
const globalLabelColor = 'var(--schematic-alert-color)'
const ruleAreaColor = 'var(--schematic-alert-color)'
const symbolFillColor = 'var(--schematic-fill-color)'

/**
 * Resolves KiCad schematic primitive colors to renderer theme variables.
 */
export class SchematicColorResolver {
    /**
     * Resolves schematic primitive stroke color.
     * @param {object} primitive Primitive row.
     * @returns {string}
     */
    static resolveInkColor(primitive = {}) {
        if (primitive.strokeColor) return primitive.strokeColor
        if (primitive.ownerIndex) return symbolColor
        if (primitive.sourceType === 'rule_area') return ruleAreaColor
        if (primitive.sourceType === 'polyline') return sheetGraphicColor
        if (primitive.isBus) return sheetGraphicColor
        if (primitive.labelKind === 'global') return globalLabelColor
        if (primitive.labelKind === 'hierarchical') return sheetGraphicColor
        if (primitive.labelKind === 'local') return labelColor
        return wireColor
    }

    /**
     * Resolves schematic primitive fill color.
     * @param {object} primitive Primitive row.
     * @returns {string}
     */
    static resolveFillColor(primitive = {}) {
        const color = KicadSchematicFill.color(primitive, {
            stroke: SchematicColorResolver.resolveInkColor(primitive),
            layer: SchematicColorResolver.resolveInkColor({
                ...primitive,
                strokeColor: undefined
            }),
            body: symbolFillColor
        })
        return color || 'none'
    }

    /**
     * Resolves schematic shape background-pass fill color.
     * @param {object} primitive Primitive row.
     * @returns {string}
     */
    static resolveBackgroundFillColor(primitive = {}) {
        return isForegroundFill(primitive)
            ? 'none'
            : SchematicColorResolver.resolveFillColor(primitive)
    }

    /**
     * Resolves schematic shape foreground-pass fill color.
     * @param {object} primitive Primitive row.
     * @returns {string}
     */
    static resolveForegroundFillColor(primitive = {}) {
        return isForegroundFill(primitive)
            ? SchematicColorResolver.resolveFillColor(primitive)
            : 'none'
    }

    /**
     * Resolves schematic text color.
     * @param {object} text Text row.
     * @returns {string}
     */
    static resolveTextColor(text = {}) {
        if (text.strokeColor) return text.strokeColor
        // A text of the symbol itself is part of its drawing, its fields are not.
        if (text.sourceType === 'symbol_text') return symbolColor
        if (text.ownerIndex) return labelColor
        if (text.labelKind === 'global') return globalLabelColor
        if (text.labelKind === 'hierarchical') return sheetGraphicColor
        return labelColor
    }
}

/**
 * Checks whether a fill is painted together with the outlines. An area in line
 * color covers the body of its symbol, while the areas of a sheet lie below the
 * symbols.
 * @param {object} primitive Primitive row.
 * @returns {boolean}
 */
function isForegroundFill(primitive) {
    return primitive.fill === 'outline' && Boolean(primitive.ownerIndex)
}
