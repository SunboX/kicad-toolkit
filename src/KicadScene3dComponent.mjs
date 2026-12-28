// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonPcbPrimitiveBuilder } from 'circuitjson-toolkit/extensions'
import { KicadFootprintBody } from './core/kicad/KicadFootprintBody.mjs'
import { PcbScene3dPackages } from './PcbScene3dPackages.mjs'

const MM_PER_MIL = 0.0254

/** Converts one native part to the same Y-up frame as the scene's pads. */
export class KicadScene3dComponent {
    /**
     * Assign unique keys in source order, before filtering mechanical holes.
     * With wrapped boards, reuse the same ids as the canonical PCB rows.
     * @param {object|object[]} document Native board or wrapped row array.
     * @param {object[]} components Source components in document order.
     * @returns {object[]} Components with keys for repeated references only.
     */
    static withKeys(document, components) {
        const seen = new Set()
        const repeated = new Set()
        const parts = components.map((part, index) => {
            const reference =
                String(part.designator || '').trim() ||
                'Component ' + (index + 1)
            if (seen.has(reference)) repeated.add(reference)
            seen.add(reference)
            return { reference, id: part.footprintId }
        })
        if (!repeated.size) return components
        if (Array.isArray(document)) {
            const rows = document.filter((row) => row?.type === 'pcb_component')
            if (rows.length === parts.length) {
                rows.forEach((row, index) => {
                    parts[index].id = row.pcb_component_id
                })
            }
        }
        const keys = CircuitJsonPcbPrimitiveBuilder.distinctComponentKeys(parts)
        return components.map((part, index) =>
            repeated.has(parts[index].reference)
                ? { ...part, componentKey: keys[index] }
                : part
        )
    }

    /**
     * Resolved models use the footprint anchor. Only a placeholder uses the
     * center of the fabrication drawing.
     * @param {object} component Component in native board coordinates.
     * @param {object} [footprint] Original footprint of the same index.
     * @param {object} board Render board in mil.
     * @param {object} registry Model registry.
     * @returns {object} Scene component.
     */
    static build(component, footprint, board, registry) {
        const excluded = KicadFootprintBody.omitted(component)
        const externalModel = excluded
            ? null
            : registry.resolveComponentModel(component)
        const fallback =
            !excluded &&
            !externalModel &&
            KicadFootprintBody.measure(component, footprint)
        const body = fallback
            ? KicadScene3dComponent.#package(fallback)
            : PcbScene3dPackages.resolve(component, {
                  width: Number(component.width || 0),
                  depth: Number(component.depth || 0)
              })
        const bottom =
            String(component.layer || 'TOP').toUpperCase() === 'BOTTOM'
        const x = fallback
            ? fallback.center.x / MM_PER_MIL
            : Number(component.x || 0)
        const y = fallback
            ? fallback.center.y / MM_PER_MIL
            : Number(component.y || 0)
        const z = (board.thicknessMil + body.sizeMil.height) / 2
        const hasNoPads =
            footprint?.id === component.footprintId &&
            footprint?.pads?.length === 0
        return {
            componentIndex: component.componentIndex,
            ...(component.componentKey
                ? { componentKey: component.componentKey }
                : {}),
            designator: String(component.designator || ''),
            mountSide: bottom ? 'bottom' : 'top',
            rotationDeg: Number(component.rotation || 0),
            positionMil: {
                x: x - board.centerX,
                y: board.centerY - y,
                z: bottom ? -z : z
            },
            boardPositionMil: { x, y: 2 * board.centerY - y, z: 0 },
            pattern: String(component.pattern || ''),
            source: String(component.source || ''),
            modelName: String(component.modelName || ''),
            modelPath: String(component.modelPath || ''),
            modelTransform: component.modelTransform || null,
            ...(excluded ? { doNotPopulate: true } : {}),
            ...(excluded || (!externalModel && hasNoPads)
                ? { renderFallbackBody: false }
                : {}),
            body,
            externalModel
        }
    }

    /**
     * @param {object} measurement Fabrication body in mm.
     * @returns {object} Procedural body in mil.
     */
    static #package(measurement) {
        const {
            family,
            size,
            pin_grid: grid,
            passive_chip: passive
        } = measurement
        const body = {
            family,
            sizeMil: {
                width: size.x / MM_PER_MIL,
                depth: size.y / MM_PER_MIL,
                height: size.z / MM_PER_MIL
            }
        }
        if (grid) {
            body.footprintModel = {
                style: 'pin-header',
                rowCount: grid.rows,
                pinCount: grid.count,
                pinPitchMil: grid.pitch / MM_PER_MIL
            }
        } else if (passive) {
            body.footprintModel = { style: 'passive-chip' }
        }
        return body
    }
}
