// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolUnits } from '../kicad/KicadSymbolUnits.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicSymbolPreviewBuilder } from './CircuitJsonSchematicSymbolPreviewBuilder.mjs'
import { CircuitJsonSchematicSymbolPreviewLayout } from './CircuitJsonSchematicSymbolPreviewLayout.mjs'
import { CircuitJsonSchematicSymbolPreviewPins } from './CircuitJsonSchematicSymbolPreviewPins.mjs'
import { CircuitJsonSourceComponentFtype } from './CircuitJsonSourceComponentFtype.mjs'
import { CircuitJsonSourceComponentMetadata } from './CircuitJsonSourceComponentMetadata.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const Layout = CircuitJsonSchematicSymbolPreviewLayout
const Pins = CircuitJsonSchematicSymbolPreviewPins
const Preview = CircuitJsonSchematicSymbolPreviewBuilder

/**
 * Appends Circuit JSON elements for schematic symbol-library models.
 */
export class CircuitJsonSchematicLibraryBuilder {
    /**
     * Appends source and preview elements for a schematic symbol library.
     * @param {object[]} circuitJson Circuit JSON element sink.
     * @param {Record<string, unknown>} model Renderer model.
     * @param {string} idScope Deterministic id scope.
     * @returns {void}
     */
    static append(circuitJson, model, idScope) {
        const symbols = Primitives.array(model.schematicLibrary?.symbols)
        const previews = symbols.map((symbol) => Preview.arrange(symbol))
        const offsets = Layout.offsets(previews.map(({ extent }) => extent))
        for (const [symbolIndex, symbol] of symbols.entries()) {
            const sourceComponentId = Primitives.id(idScope, [
                'library_symbol',
                symbol.name || symbol.itemName || symbolIndex
            ])
            circuitJson.push({
                type: 'source_component',
                source_component_id: sourceComponentId,
                name: Primitives.string(
                    symbol.name || symbol.itemName,
                    `SYMBOL_${symbolIndex + 1}`
                ),
                ftype: CircuitJsonSourceComponentFtype.infer(symbol),
                ...CircuitJsonSourceComponentMetadata.fields(symbol)
            })

            const sourcePortIds =
                CircuitJsonSchematicLibraryBuilder.#appendSourcePorts(
                    circuitJson,
                    idScope,
                    symbol,
                    symbolIndex,
                    sourceComponentId
                )
            for (const row of Preview.rows(
                idScope,
                symbol,
                symbolIndex,
                previews[symbolIndex].units,
                sourceComponentId,
                sourcePortIds
            )) {
                circuitJson.push(Layout.move(row, offsets[symbolIndex]))
            }
        }
    }

    /**
     * Appends the source ports of one symbol. Another body style usually draws
     * the same pins again, so it only adds the pins that the first one lacks.
     * @param {object[]} circuitJson Circuit JSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} symbol Parsed symbol-library entry.
     * @param {number} symbolIndex Symbol index.
     * @param {string} sourceComponentId Source component id.
     * @returns {Map<string, string>} Source port ids by pin number.
     */
    static #appendSourcePorts(
        circuitJson,
        idScope,
        symbol,
        symbolIndex,
        sourceComponentId
    ) {
        const sourcePortIds = new Map()
        const pins = Primitives.array(symbol.pins)
        const firstStyleNumbers = new Set(
            pins.flatMap((pin, pinIndex) =>
                KicadSymbolUnits.isInFirstStyle(pin)
                    ? [Pins.pinNumber(pin, pinIndex)]
                    : []
            )
        )
        for (const [pinIndex, pin] of pins.entries()) {
            const number = Pins.pinNumber(pin, pinIndex)
            if (
                !KicadSymbolUnits.isInFirstStyle(pin) &&
                firstStyleNumbers.has(number)
            ) {
                continue
            }
            const sourcePortId = Primitives.id(idScope, [
                'library_symbol_port',
                symbol.name || symbol.itemName || symbolIndex,
                pin.number || pin.name || pinIndex
            ])
            sourcePortIds.set(number, sourcePortId)
            circuitJson.push({
                type: 'source_port',
                source_port_id: sourcePortId,
                source_component_id: sourceComponentId,
                name: Primitives.string(
                    Pins.pinName(pin) || pin.number,
                    String(pinIndex + 1)
                ),
                pin_number:
                    Primitives.pinNumber(pin.number || pin.name) ?? pinIndex + 1
            })
        }
        return sourcePortIds
    }
}
