// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from './CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { KicadPcbKeepoutAreas } from '../kicad/KicadPcbKeepoutAreas.mjs'
import { NumberExtent } from '../kicad/NumberExtent.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives

/**
 * Builds CircuitJSON keepouts from the rule areas of KiCad boards.
 */
export class CircuitJsonPcbKeepoutBuilder {
    /**
     * Appends one row per rule area that forbids something on a copper layer.
     * A keepout in place of a rule area that allows everything would forbid what
     * the board allows.
     * @param {object[]} circuitJson CircuitJSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} pcb Renderer PCB model.
     * @param {Map<string, string>} pcbComponentIds Ids of the parts by position.
     * @returns {void}
     */
    static append(circuitJson, idScope, pcb, pcbComponentIds) {
        const areas = KicadPcbKeepoutAreas.of(pcb)
            .map(({ zone, layers }) => ({
                zone,
                points: CircuitJsonPcbKeepoutBuilder.#points(zone),
                layers: layers.map((name) =>
                    Primitives.layerName({ layer: name })
                )
            }))
            .filter(({ points }) => points.length >= 3)
        const ids = CircuitJsonDistinctIds.assign(
            areas.map(({ zone }) => [
                Primitives.id(idScope, [
                    'pcb_keepout',
                    zone.uuid || zone.zoneIndex
                ])
            ])
        )

        for (const [index, { zone, points, layers }] of areas.entries()) {
            const sourceLayers = KicadPcbKeepoutAreas.layerNames(zone)
            const owner =
                zone.footprintIndex === undefined
                    ? undefined
                    : pcbComponentIds.get(String(zone.footprintIndex))
            circuitJson.push({
                type: 'pcb_keepout',
                pcb_keepout_id: ids[index],
                ...(owner ? { pcb_component_id: owner } : {}),
                ...(zone.name ? { name: zone.name } : {}),
                ...CircuitJsonPcbKeepoutBuilder.#shape(points),
                layers,
                // Rule areas may also cover layers without copper.
                ...(sourceLayers.every((layer) => layer.endsWith('.Cu'))
                    ? {}
                    : { source_layers: sourceLayers }),
                keepout_targets: { ...zone.keepoutTargets }
            })
        }
    }

    /**
     * Returns the outline of one rule area without repeated points.
     * @param {Record<string, any>} zone Zone of the native board, in millimeters.
     * @returns {{ x: number, y: number }[]}
     */
    static #points(zone) {
        const points = Primitives.array(zone.points).map((point) => ({
            x: Primitives.round(Primitives.number(point.x, 0)),
            y: Primitives.round(Primitives.number(point.y, 0))
        }))
        return points.filter((point, index) => {
            const next = points[(index + 1) % points.length]
            return point.x !== next.x || point.y !== next.y
        })
    }

    /**
     * Describes the outline. CircuitJSON knows keepouts as rectangles and
     * circles only. Any other outline states the box around it, and its points
     * beside, which readers of polygons draw instead.
     * @param {{ x: number, y: number }[]} points Outline points.
     * @returns {object} Shape fields of the row.
     */
    static #shape(points) {
        const xs = points.map((point) => point.x)
        const ys = points.map((point) => point.y)
        const [left, right] = [NumberExtent.min(xs), NumberExtent.max(xs)]
        const [low, high] = [NumberExtent.min(ys), NumberExtent.max(ys)]
        const isBox =
            points.length === 4 &&
            points.every((point, index) => {
                const next = points[(index + 1) % 4]
                return (
                    (point.x === left || point.x === right) &&
                    (point.y === low || point.y === high) &&
                    (point.x === next.x) !== (point.y === next.y)
                )
            })

        return {
            shape: 'rect',
            center: {
                x: Primitives.round((left + right) / 2),
                y: Primitives.round((low + high) / 2)
            },
            width: Primitives.round(right - left),
            height: Primitives.round(high - low),
            ...(isBox ? {} : { legacy_shape: 'polygon', points })
        }
    }
}

Object.freeze(CircuitJsonPcbKeepoutBuilder.prototype)
Object.freeze(CircuitJsonPcbKeepoutBuilder)
