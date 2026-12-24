// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { KicadSymbolUnits } from '../kicad/KicadSymbolUnits.mjs'
import { CircuitJsonDistinctIds } from './CircuitJsonDistinctIds.mjs'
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
        const idNames = CircuitJsonSchematicLibraryBuilder.#idNames(
            symbols,
            idScope
        )
        const sourcePorts = CircuitJsonSchematicLibraryBuilder.#sourcePorts(
            symbols,
            idNames,
            idScope
        )
        for (const [symbolIndex, symbol] of symbols.entries()) {
            const sourceComponentId = Primitives.id(idScope, [
                'library_symbol',
                idNames[symbolIndex]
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
            for (const { id, pin } of sourcePorts[symbolIndex]) {
                circuitJson.push({
                    type: 'source_port',
                    source_port_id: id,
                    source_component_id: sourceComponentId,
                    name: Pins.pinName(pin) || Pins.pinNumber(pin) || '~',
                    ...Primitives.pinNumberField(pin.number)
                })
            }
            for (const row of Preview.rows(
                idScope,
                symbol,
                idNames[symbolIndex],
                previews[symbolIndex].units,
                sourceComponentId,
                new Map(
                    sourcePorts[symbolIndex].map(({ key, id }) => [key, id])
                )
            )) {
                circuitJson.push(Layout.move(row, offsets[symbolIndex]))
            }
            // The first half of the time went into previews and ports.
            WorkProgress.at(
                symbols.length + symbolIndex + 1,
                2 * symbols.length
            )
        }
    }

    /**
     * Returns the names that the ids of the symbols are made from. An id keeps
     * only letters and digits, so of the symbols +3V3 and 3V3 the later one
     * needs an ordinal.
     * @param {Record<string, any>[]} symbols Parsed symbol-library entries.
     * @param {string} idScope Deterministic id scope.
     * @returns {string[]}
     */
    static #idNames(symbols, idScope) {
        const names = symbols.map(
            (symbol, index) => symbol.name || symbol.itemName || index
        )
        const ids = names.map((name) =>
            Primitives.id(idScope, ['library_symbol', name])
        )
        return CircuitJsonDistinctIds.assign(ids.map((id) => [id])).map(
            (id, index) => names[index] + id.slice(ids[index].length)
        )
    }

    /**
     * Lists the source ports of all symbols with ids that name one port each.
     * @param {Record<string, any>[]} symbols Parsed symbol-library entries.
     * @param {string[]} idNames Names of the symbols for their ids.
     * @param {string} idScope Deterministic id scope.
     * @returns {{ key: string, pin: Record<string, any>, id: string }[][]} Ports by symbol.
     */
    static #sourcePorts(symbols, idNames, idScope) {
        const ports = symbols.flatMap((symbol, symbolIndex) =>
            CircuitJsonSchematicLibraryBuilder.#ports(symbol).map((port) => ({
                ...port,
                symbolIndex
            }))
        )
        const ids = CircuitJsonDistinctIds.assign(
            ports.map(({ pin, pinIndex, symbolIndex }) =>
                [[], [pinIndex]].map((position) =>
                    Primitives.id(idScope, [
                        'library_symbol_port',
                        idNames[symbolIndex],
                        pin.number || pin.name || pinIndex,
                        ...position
                    ])
                )
            )
        )
        const bySymbol = symbols.map(() => [])
        for (const [index, { key, pin, symbolIndex }] of ports.entries()) {
            bySymbol[symbolIndex].push({ key, pin, id: ids[index] })
        }
        return bySymbol
    }

    /**
     * Lists the pins of one symbol that are ports of their own. Another body
     * style usually draws the same pins again, so it only adds the pins that
     * the first one lacks. Every pin without a number is a port.
     * @param {Record<string, any>} symbol Parsed symbol-library entry.
     * @returns {{ key: string, pin: Record<string, any>, pinIndex: number }[]}
     */
    static #ports(symbol) {
        const pins = Primitives.array(symbol.pins).map((pin, pinIndex) => ({
            key: Pins.pinKey(pin, pinIndex),
            pin,
            pinIndex
        }))
        const [first, others] = [true, false].map((isFirst) =>
            pins.filter(
                ({ pin }) => KicadSymbolUnits.isInFirstStyle(pin) === isFirst
            )
        )
        const ports = new Map()
        for (const port of [...first, ...others]) {
            if (!ports.has(port.key)) ports.set(port.key, port)
        }
        return [...ports.values()]
    }
}
