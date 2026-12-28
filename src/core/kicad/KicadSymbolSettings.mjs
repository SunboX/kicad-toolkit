// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadHideFlag } from './KicadHideFlag.mjs'
import { KicadSchematicStyleParser } from './KicadSchematicStyleParser.mjs'
import { KicadSchematicTextPlacement } from './KicadSchematicTextPlacement.mjs'
import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'
import { KicadTextFont } from './KicadTextFont.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const DEFAULT_TEXT_SIZE = 1.27
// Decimals of a place in millimeters. KiCad stores fewer.
const PLACE_DECIMALS = 6

/**
 * Reads what a KiCad symbol states beside its drawing: its fields, how it shows
 * the texts of its pins, and what it takes part in.
 */
export class KicadSymbolSettings {
    /**
     * Reads the settings of a symbol in a library.
     * @param {Array} node Symbol node.
     * @returns {{ propertyRows: object[], pinNamesHidden: boolean, pinNumbersHidden: boolean, pinNameOffset: number | null, excludeFromSim: boolean, inBom: boolean, onBoard: boolean }}
     */
    static ofLibrarySymbol(node) {
        return {
            propertyRows: KicadSymbolSettings.#properties(node),
            ...KicadSymbolSettings.#pinTexts(node),
            ...KicadSymbolSettings.#participation(node)
        }
    }

    /**
     * Reads the settings of a symbol on a sheet. It has fields of its own and
     * tells what it takes part in, while its library symbol tells how the texts
     * of its pins are shown. The places of the fields count from the symbol.
     * Of a symbol with several units the sheet shows only one, so its number
     * belongs to the settings. The library symbol tells how many there are.
     * Symbols with one reference can come from different library symbols, so each
     * names its own.
     * @param {Array} node Symbol node of the sheet.
     * @param {Array | undefined} librarySymbol Embedded library symbol.
     * @returns {{ propertyRows: object[], pinNamesHidden: boolean, pinNumbersHidden: boolean, pinNameOffset: number | null, excludeFromSim: boolean, inBom: boolean, onBoard: boolean, doNotPopulate: boolean, libraryReference: string, unit?: number, unitCount?: number }}
     */
    static ofPlacedSymbol(node, librarySymbol) {
        const unitCount = KicadSymbolUnits.count(librarySymbol)
        return {
            propertyRows: KicadSymbolSettings.#properties(node).map((field) =>
                KicadSymbolSettings.#drawnField(field, node)
            ),
            ...KicadSymbolSettings.#pinTexts(librarySymbol),
            ...KicadSymbolSettings.#participation(node),
            doNotPopulate: KicadSymbolSettings.#setting(node, 'dnp', false),
            libraryReference: String(
                SExpressionTree.child(node, 'lib_id')?.[1] ?? ''
            ),
            ...(librarySymbol ? { unitCount } : {}),
            ...(unitCount > 1
                ? {
                      unit: SExpressionTree.numberValue(
                          SExpressionTree.child(node, 'unit'),
                          KicadSymbolUnits.first.unit
                      )
                  }
                : {})
        }
    }

    /**
     * Reads the name and the value of a field. The name of a private field
     * follows the word `private`, so its value is one place further back.
     * @param {Array} node Property node.
     * @returns {{ name: string, value: string, isPrivate: boolean }}
     */
    static nameAndValue(node) {
        const isPrivate =
            String(node[1]) === 'private' && typeof node[3] === 'string'
        const [name, value] = node.slice(isPrivate ? 2 : 1)
        return {
            name: String(name ?? ''),
            value: String(value ?? ''),
            isPrivate
        }
    }

    /**
     * Reads how a symbol shows the names and numbers of its pins.
     * @param {Array | undefined} node Library symbol node.
     * @returns {{ pinNamesHidden: boolean, pinNumbersHidden: boolean, pinNameOffset: number | null }} The offset is null if the symbol leaves it to KiCad.
     */
    static #pinTexts(node) {
        const offset = SExpressionTree.child(
            SExpressionTree.child(node, 'pin_names'),
            'offset'
        )
        return {
            pinNamesHidden: KicadHideFlag.pinNamesHidden(node),
            pinNumbersHidden: KicadHideFlag.pinNumbersHidden(node),
            pinNameOffset: offset
                ? SExpressionTree.numberValue(offset, null)
                : null
        }
    }

    /**
     * Reads what a symbol takes part in.
     * @param {Array} node Symbol node.
     * @returns {{ excludeFromSim: boolean, inBom: boolean, onBoard: boolean }}
     */
    static #participation(node) {
        return {
            excludeFromSim: KicadSymbolSettings.#setting(
                node,
                'exclude_from_sim',
                false
            ),
            inBom: KicadSymbolSettings.#setting(node, 'in_bom', true),
            onBoard: KicadSymbolSettings.#setting(node, 'on_board', true)
        }
    }

    /**
     * Reads a setting of a symbol that is either on or off.
     * @param {Array} node Symbol node.
     * @param {string} name Name of the setting.
     * @param {boolean} fallback What KiCad presumes without it.
     * @returns {boolean}
     */
    static #setting(node, name, fallback) {
        return SExpressionTree.booleanValue(
            SExpressionTree.child(node, name),
            fallback
        )
    }

    /**
     * Lists the fields of a symbol.
     * @param {Array} node Symbol node.
     * @returns {object[]}
     */
    static #properties(node) {
        return SExpressionTree.children(node, 'property').map(
            KicadSymbolSettings.#property
        )
    }

    /**
     * Describes a field of a placed symbol as KiCad draws it: from the place of
     * the symbol, where `y` counts up, and with the direction and the alignment
     * that the turned symbol leaves.
     * @param {object} field Field as the sheet states it.
     * @param {Array} node Symbol node of the sheet.
     * @returns {object}
     */
    static #drawnField(field, node) {
        const place = KicadSymbolSettings.#place(node)
        const placement = KicadSchematicTextPlacement.of(
            {
                symbolField: {
                    textRotation: field.at.rotation,
                    symbolRotation: place.rotation,
                    symbolMirror: String(
                        SExpressionTree.child(node, 'mirror')?.[1] ?? ''
                    )
                }
            },
            field
        )
        const point = KicadSchematicTextPlacement.anchorPoint(
            field.at,
            placement,
            field.font
        )
        const distance = (value) => Number(value.toFixed(PLACE_DECIMALS))
        return {
            ...field,
            at: {
                x: distance(point.x - place.x),
                y: distance(place.y - point.y),
                rotation: placement.isUpwards ? 90 : 0
            },
            hAlign: placement.hAlign,
            vAlign: placement.vAlign
        }
    }

    /**
     * Reads the place of a symbol or a field.
     * @param {Array} node Symbol or property node.
     * @returns {{ x: number, y: number, rotation: number }}
     */
    static #place(node) {
        const [x, y, rotation] = (
            SExpressionTree.child(node, 'at') || []
        ).slice(1)
        return {
            x: SExpressionTree.numberValue(x, 0),
            y: SExpressionTree.numberValue(y, 0),
            rotation: SExpressionTree.numberValue(rotation, 0)
        }
    }

    /**
     * Reads one field.
     * @param {Array} node Property node.
     * @returns {{ name: string, value: string, isPrivate: boolean, at: { x: number, y: number, rotation: number }, hidden: boolean, fontSize: number, font: object, color?: string, hAlign: string, vAlign: string }}
     */
    static #property(node) {
        const effects = SExpressionTree.child(node, 'effects')
        const font = SExpressionTree.child(effects, 'font')
        const size = SExpressionTree.child(font, 'size')
        const height = SExpressionTree.numberValue(size, DEFAULT_TEXT_SIZE)
        const width = SExpressionTree.numberValue(size?.[2], height)
        const justify = (SExpressionTree.child(effects, 'justify') || []).map(
            String
        )
        const color = KicadSchematicStyleParser.fontColor(node)

        return {
            ...KicadSymbolSettings.nameAndValue(node),
            at: KicadSymbolSettings.#place(node),
            hidden: KicadHideFlag.isTextHidden(node),
            fontSize: height,
            font: {
                width,
                height,
                ...KicadTextFont.onSheet(font, width, height)
            },
            ...(color ? { color } : {}),
            hAlign:
                ['left', 'right'].find((side) => justify.includes(side)) ||
                'center',
            vAlign:
                ['top', 'bottom'].find((side) => justify.includes(side)) ||
                'center'
        }
    }
}

Object.freeze(KicadSymbolSettings.prototype)
Object.freeze(KicadSymbolSettings)
