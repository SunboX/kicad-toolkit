// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
// Circuit JSON shows these fields and hides all others, unless a row tells.
const SHOWN_FIELDS = Object.freeze(['Reference', 'Value'])
const DEFAULT_TEXT_SIZE = 1.27

/**
 * Describes what a KiCad symbol states beside its drawing.
 */
export class CircuitJsonSchematicSymbolMetadata {
    /**
     * Returns the `metadata` of a `schematic_symbol` or `schematic_component`
     * row. Circuit JSON defines `kicad_symbol` for both. Settings that KiCad
     * presumes are left out.
     * @param {Record<string, any>} symbol Settings of the parsed symbol.
     * @returns {{ metadata?: { kicad_symbol: Record<string, any> } }}
     */
    static fields(symbol) {
        const properties =
            CircuitJsonSchematicSymbolMetadata.#properties(symbol)
        const pinNames = {
            ...(Number.isFinite(symbol.pinNameOffset)
                ? { offset: symbol.pinNameOffset }
                : {}),
            ...(symbol.pinNamesHidden ? { hide: true } : {})
        }
        const metadata = {
            ...(Object.keys(properties).length ? { properties } : {}),
            ...(Object.keys(pinNames).length ? { pinNames } : {}),
            ...(symbol.pinNumbersHidden ? { pinNumbers: { hide: true } } : {}),
            ...(symbol.excludeFromSim === true ? { excludeFromSim: true } : {}),
            ...(symbol.inBom === false ? { inBom: false } : {}),
            ...(symbol.onBoard === false ? { onBoard: false } : {}),
            ...(symbol.doNotPopulate === true ? { dnp: true } : {}),
            ...(symbol.libraryReference
                ? { libraryReference: symbol.libraryReference }
                : {}),
            ...(symbol.unit > 0 ? { unit: symbol.unit } : {}),
            ...(symbol.unitCount > 0 ? { unitCount: symbol.unitCount } : {})
        }
        return Object.keys(metadata).length
            ? { metadata: { kicad_symbol: metadata } }
            : {}
    }

    /**
     * Lists the fields of a symbol by name. Reference and value may be empty,
     * because a reader of the rows would make up a missing one. KiCad keeps
     * private fields to the file they stand in. A row of its own shows place and
     * font of a visible text, so only the other fields state them here.
     * @param {Record<string, any>} symbol Settings of the parsed symbol.
     * @returns {Record<string, { value: string, at?: object, effects?: object }>}
     */
    static #properties(symbol) {
        const isShown = ({ name }) => SHOWN_FIELDS.includes(name)
        return Object.fromEntries(
            Primitives.array(symbol.propertyRows)
                .filter((field) => field.name && !field.isPrivate)
                .filter((field) => field.value || isShown(field))
                .map((field) => {
                    const isDrawn = !field.hidden && Boolean(field.value)
                    const effects = {
                        ...(isShown(field) === isDrawn
                            ? {}
                            : { hide: Boolean(field.hidden) }),
                        ...(isDrawn
                            ? {}
                            : CircuitJsonSchematicSymbolMetadata.#look(field))
                    }
                    return [
                        field.name,
                        {
                            value: field.value,
                            ...(isDrawn ? {} : { at: field.at }),
                            ...(Object.keys(effects).length ? { effects } : {})
                        }
                    ]
                })
        )
    }

    /**
     * Returns font and alignment of a field as far as they differ from those
     * that KiCad presumes. The size names the height before the width, as KiCad
     * does.
     * @param {Record<string, any>} field Parsed field.
     * @returns {{ font?: object, justify?: string }}
     */
    static #look({ font: { width, height, ...style }, color, hAlign, vAlign }) {
        const isUsualSize = [width, height].every(
            (length) => length === DEFAULT_TEXT_SIZE
        )
        const font = {
            ...(isUsualSize ? {} : { size: { x: height, y: width } }),
            ...style,
            ...(color ? { color } : {})
        }
        const sides = [hAlign, vAlign].filter((side) => side !== 'center')
        return {
            ...(Object.keys(font).length ? { font } : {}),
            ...(sides.length ? { justify: sides.join(' ') } : {})
        }
    }
}

Object.freeze(CircuitJsonSchematicSymbolMetadata.prototype)
Object.freeze(CircuitJsonSchematicSymbolMetadata)
