// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonModelAdapterElements as Elements } from './CircuitJsonModelAdapterElements.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from './CircuitJsonModelAdapterPrimitives.mjs'

/**
 * Creates the rows of the nets that a board lists. They come before the rows of
 * everything that belongs to a net, so the names in a document follow from this
 * list alone.
 */
export class CircuitJsonPcbNetBuilder {
    /**
     * Appends the nets of a board in the order of its list.
     * @param {object[]} circuitJson Mutable CircuitJSON elements.
     * @param {string} idScope Stable model id scope.
     * @param {Record<string, unknown>} pcb Board of the native model.
     * @returns {Map<string, string>} Ids of the rows by the names in the file.
     */
    static append(circuitJson, idScope, pcb) {
        const sourceNetIds = new Map()
        for (const [netIndex, net] of Primitives.array(pcb.nets).entries()) {
            const netName = Primitives.string(
                net.name || net.netName,
                `NET_${netIndex + 1}`
            )
            const sourceNetId = Primitives.sourceNetId(
                idScope,
                net.name || net.netName || netIndex
            )
            sourceNetIds.set(
                String(net.name || net.netName || netIndex),
                sourceNetId
            )
            sourceNetIds.set(netName, sourceNetId)
            Elements.appendMissingSourceNet(circuitJson, sourceNetId, netName)
        }
        return sourceNetIds
    }
}
