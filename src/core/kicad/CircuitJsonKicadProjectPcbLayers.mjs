// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'
import { KicadLayerResolver } from './KicadLayerResolver.mjs'

const MOST_COPPER_LAYERS = 32

/**
 * Resolves the layers of KiCad boards.
 */
export class CircuitJsonKicadProjectPcbLayers {
    /**
     * Builds the layer table of a board. KiCad opens a board only with an even
     * number of copper layers.
     * @param {object} [context] Export context.
     * @returns {Array}
     */
    static tableNode(context = {}) {
        const inner = CircuitJsonKicadProjectPcbLayers.#copperCount(context) - 2
        return [
            'layers',
            ...KicadLayerResolver.standardLayers()
                .filter(({ name }) => {
                    const match = /^In(\d+)\.Cu$/u.exec(name)
                    return !match || Number(match[1]) <= inner
                })
                .map((layer) => [String(layer.ordinal), layer.name, layer.type])
        ]
    }

    /**
     * Returns the KiCad layer that a row names as its source.
     * @param {object} element PCB row.
     * @returns {string} KiCad layer, or an empty text.
     */
    static stated(element) {
        const layer = KicadLayerResolver.normalizeLayerName(
            Utils.text(element.source_layer)
        )
        return KicadLayerResolver.ordinalForLayer(layer) === null ? '' : layer
    }

    /**
     * Resolves one copper layer.
     * @param {unknown} value Source layer.
     * @returns {string}
     */
    static copper(value) {
        const inner = CircuitJsonKicadProjectPcbLayers.#innerNumber(value)
        if (inner) return 'In' + inner + '.Cu'
        return Utils.side(value) === 'bottom' ? 'B.Cu' : 'F.Cu'
    }

    /**
     * Counts the copper layers a board needs for its stated stack and for the
     * layers its rows use.
     * @param {object} context Export context.
     * @returns {number}
     */
    static #copperCount(context) {
        const used = (context.elements || []).reduce(
            (highest, element) =>
                Utils.text(element?.type).startsWith('pcb_')
                    ? Math.max(
                          highest,
                          ...[
                              element,
                              ...(Array.isArray(element.route)
                                  ? element.route
                                  : [])
                          ]
                              .flatMap((entry) => [
                                  entry?.layer,
                                  entry?.from_layer,
                                  entry?.to_layer,
                                  ...(Array.isArray(entry?.layers)
                                      ? entry.layers
                                      : [])
                              ])
                              .map((layer) =>
                                  CircuitJsonKicadProjectPcbLayers.#innerNumber(
                                      layer
                                  )
                              )
                      )
                    : highest,
            0
        )
        const count = Math.max(
            2,
            Math.round(Utils.number(context.board?.num_layers, 2)),
            used + 2
        )
        return Math.min(MOST_COPPER_LAYERS, count + (count % 2))
    }

    /**
     * Reads the number of an inner copper layer.
     * @param {unknown} value Source layer.
     * @returns {number} Number, or zero for every other layer.
     */
    static #innerNumber(value) {
        const name = value && typeof value === 'object' ? value.name : value
        const match = /^(?:inner(\d+)|in(\d+)\.cu)$/iu.exec(Utils.text(name))
        return match ? Number(match[1] || match[2]) : 0
    }
}
