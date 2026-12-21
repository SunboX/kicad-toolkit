// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbRowTransform as RowTransform } from './CircuitJsonKicadProjectPcbRowTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Finds the PCB rows of a part, and lays them out for its footprint.
 */
export class CircuitJsonKicadProjectPcbRows {
    /**
     * Indexes PCB rows by the part that owns them.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {{ byPart: Map<string, { element: object, index: number }[]>, bySource: Map<string, { element: object, index: number }[]>, namesFields: boolean }} Rows, and whether texts tell which field of a part they show.
     */
    static index(elements) {
        const byPart = new Map()
        const bySource = new Map()
        elements.forEach((element, index) => {
            if (!Utils.text(element?.type).startsWith('pcb_')) return
            for (const [rows, id] of [
                [byPart, Utils.text(element.pcb_component_id)],
                [bySource, Utils.text(element.source_component_id)]
            ]) {
                if (!id) continue
                if (!rows.has(id)) rows.set(id, [])
                rows.get(id).push({ element, index })
            }
        })
        const namesFields = elements.some((element) =>
            Boolean(Utils.text(element?.source_text_kind))
        )
        return { byPart, bySource, namesFields }
    }

    /**
     * Gives rows to the board whose part is not in the document. Free pads and
     * drawings of a board often name a part that nothing describes.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {object[]}
     */
    static withKnownParts(elements) {
        const parts = new Set(
            elements
                .filter((element) => element?.type === 'pcb_component')
                .map((element) => Utils.text(element.pcb_component_id))
        )
        return elements.map((element) => {
            const partId = Utils.text(element?.pcb_component_id)
            if (
                !partId ||
                parts.has(partId) ||
                !Utils.text(element.type).startsWith('pcb_')
            ) {
                return element
            }
            const { pcb_component_id: unknownPart, ...boardRow } = element
            return boardRow
        })
    }

    /**
     * Lists the PCB rows of one part in the order of the document.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {{ element: object, index: number }[]}
     */
    static owned(context, row) {
        if (row.ownedPcbRows) return row.ownedPcbRows
        const partId = Utils.text(row.pcbComponent?.pcb_component_id)
        if (!partId) return []
        const byPart = context.pcbRows.byPart.get(partId) || []
        const bySource = (
            context.pcbRows.bySource.get(Utils.text(row.sourceId)) || []
        ).filter(({ element }) => element.pcb_component_id !== partId)
        return bySource.length
            ? [...byPart, ...bySource].sort(
                  (left, right) => left.index - right.index
              )
            : byPart
    }

    /**
     * Lays a part out as its footprint lies in a library: at the origin,
     * without a turn, and on the top. KiCad flips a footprint about its
     * horizontal axis when it goes to the bottom.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {object} Component row that owns the moved rows.
     */
    static libraryRow(context, row) {
        const component = row.pcbComponent
        if (!component) return row
        const turn = -Utils.number(component.rotation, 0)
        const isFlipped = Utils.side(component.layer) === 'bottom'
        const transform = new RowTransform({
            origin: Utils.point(component) || { x: 0, y: 0 },
            turn,
            mirrorsY: isFlipped,
            swapsSides: isFlipped,
            angle: (value) =>
                RowTransform.fullTurn(
                    isFlipped ? -(value + turn) : value + turn
                )
        })
        return {
            ...row,
            pcbComponent: {
                ...component,
                center: { x: 0, y: 0 },
                rotation: 0,
                layer: 'top'
            },
            // Models lie in the frame of the footprint on both sides.
            placedPcbComponent: component,
            ownedPcbRows: CircuitJsonKicadProjectPcbRows.owned(
                context,
                row
            ).map(({ element, index }) => ({
                element: transform.apply(element),
                index
            })),
            ...(row.standalonePad
                ? { standalonePad: transform.apply(row.standalonePad) }
                : {})
        }
    }

    /**
     * Converts a board point to footprint-local coordinates.
     * @param {object} component PCB component row.
     * @param {{ x: number, y: number }} point Board point.
     * @returns {{ x: number, y: number }} Point with `y` pointing down.
     */
    static localPoint(component, point) {
        const local = new RowTransform({
            origin: Utils.point(component) || { x: 0, y: 0 },
            turn: -Utils.number(component.rotation, 0),
            mirrorsY: true
        }).point(point.x, point.y)
        return local
    }
}
