// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadPcbAreaRows } from '../core/kicad/KicadPcbAreaRows.mjs'

// Reports about a document and its raw file tree. No drawing, 3D view, bill of
// materials, or exporter reads them.
const LEFT_OUT = Object.freeze({
    pcb: Object.freeze([
        'layerUsage',
        'regionSemantics',
        'fidelityDiagnostics',
        'geometryReadiness',
        'modelReadiness',
        'rigidFlexTopology',
        'routeAnalysis',
        'reviewMetadata',
        'footprintExtractionManifest'
    ]),
    schematic: Object.freeze(['kicadAst', 'geometryReadiness'])
})
// Edges of the filled areas. Drawings take the points of the parsed board.
const AREA_EDGES = Object.freeze([
    'pcb.polygons.segments',
    'pcb.polygons.contours'
])

/**
 * Native model for viewers: everything that is drawn, listed, or exported,
 * without the reports and without the edges of filled areas, which it would
 * hold twice. It is smaller to build, to send, and to keep.
 */
export class KicadViewModel {
    /** Extension id that selects this model. */
    static EXTENSION_ID = 'kicad.view-model'

    /**
     * Takes the reports and the edges of filled areas out of a native model.
     * @param {Record<string, any>} native Native model.
     * @returns {{ native: Record<string, any>, omitted: string[] }} Smaller model and the parts it lacks.
     */
    static reduce(native) {
        const omitted = []
        const reduced = { ...native }
        for (const [section, names] of Object.entries(LEFT_OUT)) {
            if (!native?.[section]) continue
            omitted.push(...names.map((name) => `${section}.${name}`))
            reduced[section] = Object.fromEntries(
                Object.entries(native[section]).filter(
                    ([name]) => !names.includes(name)
                )
            )
        }
        if (Array.isArray(reduced.pcb?.polygons)) {
            omitted.push(...AREA_EDGES)
            reduced.pcb.polygons = KicadPcbAreaRows.withoutEdges(
                reduced.pcb.polygons
            )
        }
        return { native: reduced, omitted }
    }
}

Object.freeze(KicadViewModel.prototype)
Object.freeze(KicadViewModel)
