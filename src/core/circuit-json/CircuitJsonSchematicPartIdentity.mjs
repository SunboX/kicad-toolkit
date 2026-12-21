// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from './CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicPartProperties } from './CircuitJsonSchematicPartProperties.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
// Places of a sheet that are closer than this are the same one.
const SMALLEST_STEP = 0.001
// Steps from the body of a symbol along its pins, where `y` counts down.
const OUTWARD = Object.freeze({
    left: [-1, 0],
    right: [1, 0],
    up: [0, -1],
    down: [0, 1]
})

/**
 * Names the placed symbols of a schematic and the parts that they show. Every
 * placed symbol is drawn on its own, so it has a `schematic_component` of its
 * own. The units of one part carry the reference of the part and share its
 * `source_component`.
 */
export class CircuitJsonSchematicPartIdentity {
    /**
     * Names the placed symbols of one sheet. A symbol is named after the
     * reference of its part, and a symbol whose reference names an earlier one
     * also after its own unique id, so the first symbol of every part keeps the
     * plain id. Power symbols stand for nets and show no part. Every entry
     * names the properties that all units of its part carry together.
     * @param {unknown} components Placed symbols of the native schematic.
     * @param {string} idScope Document id scope.
     * @returns {{ component: Record<string, any>, componentIndex: number, sourceComponentId: string, schematicComponentId: string, isFirstOfPart: boolean, partProperties: Record<string, unknown> }[]} One entry per placed symbol of a part, in document order.
     */
    static of(components, idScope) {
        const placed = [...Primitives.array(components).entries()].filter(
            ([, component]) => !Primitives.isPowerSymbol(component)
        )
        const drawnIds = CircuitJsonDistinctIds.assign(
            placed.map(([componentIndex, component]) =>
                CircuitJsonSchematicPartIdentity.#drawnIds(
                    idScope,
                    component,
                    componentIndex
                )
            )
        )
        const parts = new Map()
        const symbols = placed.map(([componentIndex, component], position) => {
            const sourceComponentId = Primitives.id(idScope, [
                'source_component',
                CircuitJsonSchematicPartIdentity.#name(
                    component,
                    componentIndex
                )
            ])
            const isFirstOfPart = !parts.has(sourceComponentId)
            if (isFirstOfPart) parts.set(sourceComponentId, [])
            parts.get(sourceComponentId).push(component)

            return {
                component,
                componentIndex,
                sourceComponentId,
                schematicComponentId: drawnIds[position],
                isFirstOfPart
            }
        })
        const properties = new Map(
            [...parts].map(([sourceComponentId, units]) => [
                sourceComponentId,
                CircuitJsonSchematicPartProperties.combine(units)
            ])
        )

        return symbols.map((symbol) => ({
            ...symbol,
            partProperties: properties.get(symbol.sourceComponentId)
        }))
    }

    /**
     * Returns the place of the `schematic_port` of one pin: the end of the pin
     * at the body of the symbol. A hidden pin draws no line that would lead
     * from there to its wires, so its port stands where it connects.
     * @param {Record<string, any>} pin Native schematic pin.
     * @returns {{ x: number, y: number }}
     */
    static pinPoint(pin) {
        return pin.visible === false
            ? CircuitJsonSchematicPartIdentity.#connectionPoint(pin)
            : Primitives.point(pin.x, pin.y)
    }

    /**
     * Finds the pins that stay open on purpose. A sheet marks the place where
     * such a pin connects with a cross.
     * @param {Record<string, any>} schematic Native schematic model.
     * @returns {Set<Record<string, any>>}
     */
    static openPins(schematic) {
        const key = ({ x, y }) =>
            Math.round(x / SMALLEST_STEP) + ':' + Math.round(y / SMALLEST_STEP)
        const marks = new Set(Primitives.array(schematic.crosses).map(key))
        return new Set(
            Primitives.array(schematic.pins).filter((pin) =>
                marks.has(
                    key(CircuitJsonSchematicPartIdentity.#connectionPoint(pin))
                )
            )
        )
    }

    /**
     * Describes how one pin is drawn. Its `schematic_port` stands at the body
     * of the symbol, so the outer end of a drawn pin lies the length of its
     * line away in the direction it faces. A hidden pin and a pin without
     * length draw no line and state no length.
     * @param {Record<string, any>} pin Native schematic pin.
     * @param {string | undefined} schematicComponentId Placed symbol that shows the pin.
     * @returns {{ schematic_component_id?: string, pin_length?: number, display_pin_label?: string }} Known fields.
     */
    static pinDrawing(pin, schematicComponentId) {
        const length =
            pin.visible === false
                ? 0
                : Primitives.round(Primitives.number(pin.length, 0))
        const label = CircuitJsonSchematicPartIdentity.#pinLabel(pin)

        return {
            ...(schematicComponentId
                ? { schematic_component_id: schematicComponentId }
                : {}),
            ...(length > 0 ? { pin_length: length } : {}),
            ...(label === null ? {} : { display_pin_label: label })
        }
    }

    /**
     * Returns the outer end of a pin, where its wires end.
     * @param {Record<string, any>} pin Native schematic pin.
     * @returns {{ x: number, y: number }}
     */
    static #connectionPoint(pin) {
        const length = Primitives.number(pin.length, 0)
        const [stepX, stepY] =
            OUTWARD[Primitives.facingDirection(pin)] || OUTWARD.right
        return Primitives.point(
            Primitives.number(pin.x, 0) + stepX * length,
            Primitives.number(pin.y, 0) + stepY * length
        )
    }

    /**
     * Returns the text that KiCad shows at a pin: its name, or else its number.
     * @param {Record<string, any>} pin Native schematic pin.
     * @returns {string | null} An empty text where it shows none, and nothing if the source does not tell.
     */
    static #pinLabel(pin) {
        if (
            typeof pin.nameVisible !== 'boolean' ||
            typeof pin.numberVisible !== 'boolean'
        ) {
            return null
        }
        const number = Primitives.string(pin.pinNumber || pin.designator, '')
        if (pin.nameVisible) return Primitives.string(pin.name, '')
        return pin.numberVisible && number !== '~' ? number : ''
    }

    /**
     * Lists the ids that one placed symbol asks for: the plain id of its part
     * and, where the source gives it a unique id, one that adds it.
     * @param {string} idScope Document id scope.
     * @param {Record<string, any>} component Placed symbol.
     * @param {number} componentIndex Position among the placed symbols.
     * @returns {string[]} Ids, the preferred one first.
     */
    static #drawnIds(idScope, component, componentIndex) {
        const name = CircuitJsonSchematicPartIdentity.#name(
            component,
            componentIndex
        )
        const uniqueId = String(component.ownerIndex ?? '').trim()

        return [
            Primitives.id(idScope, ['schematic_component', name]),
            ...(uniqueId
                ? [
                      Primitives.id(idScope, [
                          'schematic_component',
                          name,
                          uniqueId
                      ])
                  ]
                : [])
        ]
    }

    /**
     * Returns what names the part of one placed symbol.
     * @param {Record<string, any>} component Placed symbol.
     * @param {number} componentIndex Position among the placed symbols.
     * @returns {unknown} Reference, name, or position.
     */
    static #name(component, componentIndex) {
        return component.designator || component.name || componentIndex
    }
}

Object.freeze(CircuitJsonSchematicPartIdentity.prototype)
Object.freeze(CircuitJsonSchematicPartIdentity)
