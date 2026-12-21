// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
// Circuit JSON shows these fields and hides all others, unless a row tells.
const SHOWN_FIELDS = Object.freeze(['Reference', 'Value'])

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
            ...(symbol.doNotPopulate === true ? { dnp: true } : {})
        }
        return Object.keys(metadata).length
            ? { metadata: { kicad_symbol: metadata } }
            : {}
    }

    /**
     * Lists the fields of a symbol by name. Reference and value may be empty,
     * because a reader of the rows would make up a missing one. KiCad keeps
     * private fields to the file they stand in.
     * @param {Record<string, any>} symbol Settings of the parsed symbol.
     * @returns {Record<string, { value: string, effects?: { hide: boolean } }>}
     */
    static #properties(symbol) {
        const isShown = ({ name }) => SHOWN_FIELDS.includes(name)
        return Object.fromEntries(
            Primitives.array(symbol.propertyRows)
                .filter((field) => field.name && !field.isPrivate)
                .filter((field) => field.value || isShown(field))
                .map((field) => [
                    field.name,
                    {
                        value: field.value,
                        ...(isShown(field) === !field.hidden
                            ? {}
                            : { effects: { hide: Boolean(field.hidden) } })
                    }
                ])
        )
    }
}

Object.freeze(CircuitJsonSchematicSymbolMetadata.prototype)
Object.freeze(CircuitJsonSchematicSymbolMetadata)
