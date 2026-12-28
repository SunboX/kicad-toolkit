// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadBoardOutlineBuilder } from './KicadBoardOutlineBuilder.mjs'
import { KicadPcbDimensionReadModelBuilder } from './KicadPcbDimensionReadModelBuilder.mjs'
import { KicadPcb3dModelReadinessReportBuilder } from './KicadPcb3dModelReadinessReportBuilder.mjs'
import { KicadPcbFidelityDiagnosticsBuilder } from './KicadPcbFidelityDiagnosticsBuilder.mjs'
import { KicadPcbGeometryReadinessReportBuilder } from './KicadPcbGeometryReadinessReportBuilder.mjs'
import { KicadPcbLayerStackReadModelBuilder } from './KicadPcbLayerStackReadModelBuilder.mjs'
import { KicadPcbLayerUsageReportBuilder } from './KicadPcbLayerUsageReportBuilder.mjs'
import { KicadPcbPlacedFootprintManifestBuilder } from './KicadPcbPlacedFootprintManifestBuilder.mjs'
import { KicadPcbRegionSemanticsBuilder } from './KicadPcbRegionSemanticsBuilder.mjs'
import { KicadPcbReviewMetadataBuilder } from './KicadPcbReviewMetadataBuilder.mjs'
import { KicadPcbRigidFlexTopologyBuilder } from './KicadPcbRigidFlexTopologyBuilder.mjs'
import { KicadPcbRouteAnalysisBuilder } from './KicadPcbRouteAnalysisBuilder.mjs'

const MILS_PER_MILLIMETER = 1000 / 25.4

/**
 * Attaches deterministic PCB read-model sidecars to parsed KiCad boards.
 */
export class KicadPcbDocumentSidecarBuilder {
    /**
     * Attaches route, review, and placed-footprint sidecars.
     * @param {object} pcb Normalized PCB model.
     * @param {{ fileName?: string, includeReports?: boolean }} [options] Sidecar options. Without reports, only the layer stack, the dimensions, and the boards of a file with several ones are attached.
     * @returns {object}
     */
    static attach(pcb, options = {}) {
        pcb.layerStack = KicadPcbLayerStackReadModelBuilder.build(pcb)
        const boardPieces = KicadBoardOutlineBuilder.pieces(
            pcb.kicadBoard,
            (value) => Number(value || 0) * MILS_PER_MILLIMETER
        )
        if (boardPieces.length) pcb.boardPieces = boardPieces
        if (options.includeReports === false) {
            pcb.dimensions = KicadPcbDimensionReadModelBuilder.build(pcb)
            return pcb
        }

        const routeAnalysis = KicadPcbRouteAnalysisBuilder.build(pcb)

        pcb.layerUsage = KicadPcbLayerUsageReportBuilder.build(pcb)
        pcb.dimensions = KicadPcbDimensionReadModelBuilder.build(pcb)
        pcb.regionSemantics = KicadPcbRegionSemanticsBuilder.build(pcb)
        pcb.fidelityDiagnostics = KicadPcbFidelityDiagnosticsBuilder.build(pcb)
        pcb.geometryReadiness =
            KicadPcbGeometryReadinessReportBuilder.build(pcb)
        pcb.modelReadiness = KicadPcb3dModelReadinessReportBuilder.build(pcb)
        pcb.rigidFlexTopology = KicadPcbRigidFlexTopologyBuilder.build(pcb)
        pcb.routeAnalysis = routeAnalysis
        pcb.reviewMetadata = KicadPcbReviewMetadataBuilder.build({
            ...pcb,
            routeAnalysis
        })
        pcb.footprintExtractionManifest =
            KicadPcbPlacedFootprintManifestBuilder.build({
                fileName: options.fileName || '',
                pcb
            })

        return pcb
    }
}
