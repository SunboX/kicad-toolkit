// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadHideFlag } from './KicadHideFlag.mjs'
import { KicadTextFont } from './KicadTextFont.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const DEFAULT_TEXT_SIZE = 1.27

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
     * of its pins are shown.
     * @param {Array} node Symbol node of the sheet.
     * @param {Array | undefined} librarySymbol Embedded library symbol.
     * @returns {{ propertyRows: object[], pinNamesHidden: boolean, pinNumbersHidden: boolean, pinNameOffset: number | null, excludeFromSim: boolean, inBom: boolean, onBoard: boolean, doNotPopulate: boolean }}
     */
    static ofPlacedSymbol(node, librarySymbol) {
        return {
            propertyRows: KicadSymbolSettings.#properties(node),
            ...KicadSymbolSettings.#pinTexts(librarySymbol),
            ...KicadSymbolSettings.#participation(node),
            doNotPopulate: KicadSymbolSettings.#setting(node, 'dnp', false)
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
     * Reads one field.
     * @param {Array} node Property node.
     * @returns {{ name: string, value: string, isPrivate: boolean, at: { x: number, y: number, rotation: number }, hidden: boolean, fontSize: number, font: object, hAlign: string, vAlign: string }}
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
        const [x, y, rotation] = (
            SExpressionTree.child(node, 'at') || []
        ).slice(1)

        return {
            ...KicadSymbolSettings.nameAndValue(node),
            at: {
                x: SExpressionTree.numberValue(x, 0),
                y: SExpressionTree.numberValue(y, 0),
                rotation: SExpressionTree.numberValue(rotation, 0)
            },
            hidden: KicadHideFlag.isTextHidden(node),
            fontSize: height,
            font: KicadTextFont.onSheet(font, width, height),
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
