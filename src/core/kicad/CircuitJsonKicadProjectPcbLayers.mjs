// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'
import { KicadLayerResolver } from './KicadLayerResolver.mjs'

const MOST_COPPER_LAYERS = 32
/** KiCad 8 knows this many user layers, and opens no board that lists more. */
const FIRST_USER_LAYERS = 9

/**
 * Resolves the layers of KiCad boards.
 */
export class CircuitJsonKicadProjectPcbLayers {
    /**
     * Builds the layer table of a board. KiCad opens a board only with an even
     * number of copper layers. Further user layers are listed as far as a row
     * is on them.
     * @param {object} [context] Export context.
     * @returns {Array}
     */
    static tableNode(context = {}) {
        const inner = CircuitJsonKicadProjectPcbLayers.#copperCount(context) - 2
        const further =
            CircuitJsonKicadProjectPcbLayers.furtherUserLayers(context)
        return [
            'layers',
            ...KicadLayerResolver.standardLayers()
                .filter(({ name }) => {
                    const match = /^In(\d+)\.Cu$/u.exec(name)
                    if (match) return Number(match[1]) <= inner
                    return !isFurtherUserLayer(name) || further.has(name)
                })
                .map((layer) => [String(layer.ordinal), layer.name, layer.type])
        ]
    }

    /**
     * Collects the user layers of a board that KiCad has since version 9.
     * @param {object} [context] Export context.
     * @returns {Set<string>} Names from `User.10` on.
     */
    static furtherUserLayers(context = {}) {
        return new Set(
            (context.elements || [])
                .flatMap((element) => [
                    element?.source_layer,
                    ...(Array.isArray(element?.source_layers)
                        ? element.source_layers
                        : [])
                ])
                .map((layer) => Utils.text(layer))
                .filter((layer) => isFurtherUserLayer(layer))
        )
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
     * Returns whether a trace or a copper pour has no solder mask on it. Only
     * tracks and drawn shapes of KiCad 9 can state that.
     * @param {object} element PCB row.
     * @returns {boolean}
     */
    static isExposed(element) {
        return (
            element?.is_covered_with_solder_mask === false ||
            element?.covered_with_solder_mask === false
        )
    }

    /**
     * Builds the nodes with the layers of a track or a drawn shape, and with
     * the margin of its opening in the solder mask.
     * @param {unknown} value Source layer.
     * @param {object} element PCB row.
     * @returns {Array[]}
     */
    static copperNodes(value, element) {
        const layer = CircuitJsonKicadProjectPcbLayers.copper(value)
        const face = /^([FB])\./u.exec(layer)?.[1]
        if (!face || !CircuitJsonKicadProjectPcbLayers.isExposed(element)) {
            return [['layer', layer]]
        }
        const margin = Utils.number(element.solder_mask_margin, 0)
        return [
            ['layers', layer, face + '.Mask'],
            ...(margin ? [['solder_mask_margin', margin]] : [])
        ]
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
     * Returns the exact layer of a row. Several deep inner layers share the
     * last name that CircuitJSON has, and the KiCad layer beside tells them
     * apart. It never moves copper between the inside and the outside.
     * @param {unknown} layer Layer that the row names.
     * @param {unknown} stated KiCad layer that the row states beside.
     * @returns {unknown}
     */
    static exact(layer, stated) {
        const { copper } = CircuitJsonKicadProjectPcbLayers
        return isInner(copper(layer)) && isInner(stated) ? stated : layer
    }

    /**
     * Resolves the copper layers of a row on several ones, from the top to the
     * bottom.
     * @param {unknown[]} layers Layers that the row names.
     * @param {unknown} stated KiCad layers that the row states beside.
     * @returns {string[]}
     */
    static exactList(layers, stated) {
        const names = layers.map((layer) =>
            CircuitJsonKicadProjectPcbLayers.copper(layer)
        )
        const inner = (Array.isArray(stated) ? stated : []).filter(isInner)
        if (!inner.length || !names.some(isInner)) return names
        const outer = names.filter((name) => !isInner(name))
        return [...new Set([...outer, ...inner])].sort(
            (left, right) =>
                KicadLayerResolver.ordinalForLayer(left) -
                KicadLayerResolver.ordinalForLayer(right)
        )
    }

    /**
     * Resolves the two layers at which a via ends, the upper one first. Rows
     * may list all layers in between, and KiCad opens no board with a via that
     * names more or less than two. One that does not tell both of its ends goes
     * through the board.
     * @param {unknown[]} layers Layers that the row names.
     * @param {unknown} stated KiCad layers that the row states beside.
     * @returns {string[]}
     */
    static ends(layers, stated) {
        const names = CircuitJsonKicadProjectPcbLayers.exactList(layers, stated)
        const sorted = [...new Set(names)].sort(
            (left, right) =>
                KicadLayerResolver.ordinalForLayer(left) -
                KicadLayerResolver.ordinalForLayer(right)
        )
        return sorted.length > 1 ? [sorted[0], sorted.at(-1)] : ['F.Cu', 'B.Cu']
    }

    /**
     * Returns whether one via reaches all layers that another one does.
     * @param {string[]} ends Layers at the ends of the one, the upper one first.
     * @param {string[]} others Layers at the ends of the other.
     * @returns {boolean}
     */
    static covers(ends, others) {
        const place = (name) => KicadLayerResolver.ordinalForLayer(name)
        return (
            place(ends[0]) <= place(others[0]) &&
            place(ends[1]) >= place(others[1])
        )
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
                                  entry?.source_layer,
                                  ...[
                                      entry?.layers,
                                      entry?.source_layers
                                  ].flatMap((layers) =>
                                      Array.isArray(layers) ? layers : []
                                  )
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

/**
 * Returns whether a name is that of an inner copper layer of KiCad.
 * @param {unknown} name Layer name.
 * @returns {boolean}
 */
function isInner(name) {
    return KicadLayerResolver.layerClass(Utils.text(name)) === 'inner_copper'
}

/**
 * Returns whether a name is that of a user layer that KiCad 8 does not know.
 * @param {string} name KiCad layer.
 * @returns {boolean}
 */
function isFurtherUserLayer(name) {
    const number = Number(/^User\.(\d+)$/u.exec(name)?.[1])
    return (
        number > FIRST_USER_LAYERS &&
        KicadLayerResolver.ordinalForLayer(name) !== null
    )
}
