// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** CircuitJSON knows this many inner copper layers, KiCad thirty. */
const LAST_INNER_LAYER = 8

const INNER_NAME = /^inner(\d+)$/u

/**
 * Names the copper layers of boards as CircuitJSON does. The builders count all
 * inner layers. Those below the last one that CircuitJSON knows share its name,
 * because no reader opens a board with an unknown layer, and because copper
 * inside of a board must never appear on its outside. Such rows and route
 * points state in addition the KiCad layer that they are really on.
 */
export class CircuitJsonPcbCopperLayerNames {
    /**
     * Renames the layers of all board rows.
     * @param {object[]} circuitJson Rows, which are changed in place.
     * @returns {void}
     */
    static apply(circuitJson) {
        for (const row of circuitJson) {
            if (!String(row?.type).startsWith('pcb_')) continue
            CircuitJsonPcbCopperLayerNames.#rename(row)
            if (!Array.isArray(row.route)) continue
            for (const point of row.route) {
                CircuitJsonPcbCopperLayerNames.#rename(point)
            }
        }
    }

    /**
     * Renames the layers of one row or of one point of a route.
     * @param {Record<string, any>} row Row or route point.
     * @returns {void}
     */
    static #rename(row) {
        const Names = CircuitJsonPcbCopperLayerNames
        if (Names.#isDeep(row.layer)) {
            if (!row.source_layers) {
                row.source_layer ||= Names.#kicadName(row.layer)
            }
            row.layer = Names.#name(row.layer)
        }
        if (Array.isArray(row.layers) && row.layers.some(Names.#isDeep)) {
            const further = (row.source_layers || []).filter(
                (layer) => !String(layer).endsWith('.Cu')
            )
            row.source_layers = [
                ...row.layers.map(Names.#kicadName),
                ...further
            ]
            row.layers = [...new Set(row.layers.map(Names.#name))]
        }
        if (Names.#isDeep(row.from_layer) || Names.#isDeep(row.to_layer)) {
            const ends = [row.from_layer, row.to_layer]
            row.source_layers = ends.map(Names.#kicadName)
            ;[row.from_layer, row.to_layer] = ends.map(Names.#name)
        }
    }

    /**
     * Tells whether CircuitJSON has no name for an inner layer.
     * @param {unknown} layer Layer name that counts all inner layers.
     * @returns {boolean}
     */
    static #isDeep(layer) {
        return Number(INNER_NAME.exec(String(layer))?.[1]) > LAST_INNER_LAYER
    }

    /**
     * Returns the CircuitJSON name of a layer.
     * @param {string} layer Layer name that counts all inner layers.
     * @returns {string}
     */
    static #name(layer) {
        return CircuitJsonPcbCopperLayerNames.#isDeep(layer)
            ? 'inner' + LAST_INNER_LAYER
            : layer
    }

    /**
     * Returns the KiCad name of a copper layer.
     * @param {string} layer Layer name that counts all inner layers.
     * @returns {string}
     */
    static #kicadName(layer) {
        const inner = INNER_NAME.exec(layer)?.[1]
        if (inner) return 'In' + inner + '.Cu'
        return layer === 'bottom' ? 'B.Cu' : 'F.Cu'
    }
}

Object.freeze(CircuitJsonPcbCopperLayerNames.prototype)
Object.freeze(CircuitJsonPcbCopperLayerNames)
