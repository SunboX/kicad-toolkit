// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from './CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives

/**
 * Names the placed footprints of a board. A board may repeat a reference, for
 * example for logos, mounting holes, and placeholders, and every footprint is
 * still a part of its own.
 */
export class CircuitJsonPcbPartIdentity {
    /**
     * Names the footprints of one board. The first footprint with a reference
     * gets the plain ids of it. Every further one adds its own unique id, or a
     * number where the file has none or repeats it.
     * @param {unknown} components Placed footprints of the native board.
     * @param {string} idScope Document id scope.
     * @returns {{ component: Record<string, any>, componentIndex: number, name: unknown, sourceComponentId: string, pcbComponentId: string }[]} One entry per footprint, in document order.
     */
    static of(components, idScope) {
        const parts = Primitives.array(components)
        const sourceIds = CircuitJsonPcbPartIdentity.#ids(
            parts,
            idScope,
            'source_component'
        )
        const pcbIds = CircuitJsonPcbPartIdentity.#ids(
            parts,
            idScope,
            'pcb_component'
        )

        return parts.map((component, componentIndex) => ({
            component,
            componentIndex,
            name: CircuitJsonPcbPartIdentity.#distinctName(
                component,
                componentIndex,
                pcbIds[componentIndex],
                idScope
            ),
            sourceComponentId: sourceIds[componentIndex],
            pcbComponentId: pcbIds[componentIndex]
        }))
    }

    /**
     * Indexes the parts by everything that other rows call them. A position or
     * an id of the file names one footprint. A reference may name several and
     * may look like a position, so it only counts where nothing else does, and
     * it leads to the first part that has it.
     * @param {{ component: Record<string, any>, componentIndex: number }[]} parts Named footprints.
     * @param {'sourceComponentId' | 'pcbComponentId'} field Id to look up.
     * @returns {Map<string, string>} Ids by key.
     */
    static index(parts, field) {
        const ids = new Map()
        const add = (part, keys) => {
            for (const key of keys) {
                const value = String(key ?? '').trim()
                if (value && !ids.has(value)) ids.set(value, part[field])
            }
        }
        for (const part of parts) {
            add(part, [
                Primitives.componentKey(part.component, part.componentIndex),
                part.component.footprintId
            ])
        }
        for (const part of parts) {
            const { designator, name, reference } = part.component
            add(part, [designator, name, reference])
        }
        return ids
    }

    /**
     * Gives every footprint one id of a row type.
     * @param {Record<string, any>[]} parts Placed footprints.
     * @param {string} idScope Document id scope.
     * @param {string} type Row type.
     * @returns {string[]} Distinct ids in the order of the footprints.
     */
    static #ids(parts, idScope, type) {
        return CircuitJsonDistinctIds.assign(
            parts.map((component, componentIndex) => {
                const name = CircuitJsonPcbPartIdentity.#name(
                    component,
                    componentIndex
                )
                const uniqueId = String(component.uuid ?? '').trim()
                return [
                    Primitives.id(idScope, [type, name]),
                    ...(uniqueId
                        ? [Primitives.id(idScope, [type, name, uniqueId])]
                        : [])
                ]
            })
        )
    }

    /**
     * Returns what names one footprint alone, for the ids of its further rows.
     * @param {Record<string, any>} component Placed footprint.
     * @param {number} componentIndex Position among the footprints.
     * @param {string} pcbComponentId Distinct id of the footprint.
     * @param {string} idScope Document id scope.
     * @returns {unknown} Its reference, or for a repeated one the end of its id.
     */
    static #distinctName(component, componentIndex, pcbComponentId, idScope) {
        const name = CircuitJsonPcbPartIdentity.#name(component, componentIndex)
        const prefix = Primitives.id(idScope, ['pcb_component'])
        return pcbComponentId ===
            Primitives.id(idScope, ['pcb_component', name])
            ? name
            : pcbComponentId.slice(prefix.length + 1)
    }

    /**
     * Returns what a board calls one footprint.
     * @param {Record<string, any>} component Placed footprint.
     * @param {number} componentIndex Position among the footprints.
     * @returns {unknown} Reference, name, or position.
     */
    static #name(component, componentIndex) {
        return component.designator || component.name || componentIndex
    }
}

Object.freeze(CircuitJsonPcbPartIdentity.prototype)
Object.freeze(CircuitJsonPcbPartIdentity)
