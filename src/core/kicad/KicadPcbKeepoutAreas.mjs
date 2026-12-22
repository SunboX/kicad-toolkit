// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadLayerResolver } from './KicadLayerResolver.mjs'

const COPPER_LAYER = /^(?:F|B|In\d+)\.Cu$/u

/**
 * Finds the keepouts among the zones of KiCad boards.
 */
export class KicadPcbKeepoutAreas {
    /**
     * Lists the rule areas that forbid something on a copper layer. A rule area
     * that allows everything only carries a name for design rules.
     * @param {Record<string, any> | null | undefined} board Native board.
     * @returns {{ zone: Record<string, any>, layers: string[] }[]} Zones with their copper layers from the top to the bottom.
     */
    static of(board) {
        const zones = Array.isArray(board?.zoneSemantics)
            ? board.zoneSemantics
            : []
        return zones
            .filter((zone) => zone?.isKeepout === true)
            .map((zone) => ({
                zone,
                layers: KicadPcbKeepoutAreas.#copperLayers(zone, board)
            }))
            .filter(({ layers }) => layers.length > 0)
    }

    /**
     * Lists the layers that one zone names.
     * @param {Record<string, any>} zone Zone of the native board.
     * @returns {string[]}
     */
    static layerNames(zone) {
        return (
            Array.isArray(zone.layerKeys) ? zone.layerKeys : [zone.layerKey]
        )
            .map((name) => String(name || ''))
            .filter(Boolean)
    }

    /**
     * Lists the copper layers of one zone from the top to the bottom.
     * @param {Record<string, any>} zone Zone of the native board.
     * @param {Record<string, any>} board Native board.
     * @returns {string[]}
     */
    static #copperLayers(zone, board) {
        const stack = (Array.isArray(board.layers) ? board.layers : [])
            .map((layer) => String(layer?.canonicalName || layer?.name || ''))
            .filter((name) => COPPER_LAYER.test(name))
        const names = KicadPcbKeepoutAreas.layerNames(zone)
            .flatMap((name) => (name === '*.Cu' ? stack : [name]))
            .filter((name) => COPPER_LAYER.test(name))
        return [...new Set(names)].sort(
            (left, right) =>
                KicadLayerResolver.ordinalForLayer(left) -
                KicadLayerResolver.ordinalForLayer(right)
        )
    }
}

Object.freeze(KicadPcbKeepoutAreas.prototype)
Object.freeze(KicadPcbKeepoutAreas)
