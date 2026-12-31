// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'
import { KicadFootprintBody } from '../kicad/KicadFootprintBody.mjs'
import { KicadSolderMaskColor } from '../kicad/KicadSolderMaskColor.mjs'

import { CircuitJsonModelSchema } from './CircuitJsonModelSchema.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonModelAdapterElements } from './CircuitJsonModelAdapterElements.mjs'
import { CircuitJsonModelProjectionContext } from './CircuitJsonModelProjectionContext.mjs'
import { CircuitJsonDistinctIds } from './CircuitJsonDistinctIds.mjs'
import { CircuitJsonGeneratedAssetContext } from './CircuitJsonGeneratedAssetContext.mjs'
import { CircuitJsonPcbArtworkBuilder } from './CircuitJsonPcbArtworkBuilder.mjs'
import { CircuitJsonPcbCopperLayerNames } from './CircuitJsonPcbCopperLayerNames.mjs'
import { CircuitJsonPcbCopperPourBuilder } from './CircuitJsonPcbCopperPourBuilder.mjs'
import { CircuitJsonPcbCadComponentBuilder } from './CircuitJsonPcbCadComponentBuilder.mjs'
import { CircuitJsonPcbKeepoutBuilder } from './CircuitJsonPcbKeepoutBuilder.mjs'
import { CircuitJsonPcbLibraryBuilder } from './CircuitJsonPcbLibraryBuilder.mjs'
import { CircuitJsonPcbNetBuilder } from './CircuitJsonPcbNetBuilder.mjs'
import { CircuitJsonPcbPadBuilder } from './CircuitJsonPcbPadBuilder.mjs'
import { CircuitJsonPcbPartIdentity } from './CircuitJsonPcbPartIdentity.mjs'
import { CircuitJsonPcbTextBuilder } from './CircuitJsonPcbTextBuilder.mjs'
import { CircuitJsonPcbTraceRouteBuilder } from './CircuitJsonPcbTraceRouteBuilder.mjs'
import { CircuitJsonProjectMetadataBuilder } from './CircuitJsonProjectMetadataBuilder.mjs'
import { CircuitJsonSchematicLibraryBuilder } from './CircuitJsonSchematicLibraryBuilder.mjs'
import { CircuitJsonSchematicGraphicsBuilder } from './CircuitJsonSchematicGraphicsBuilder.mjs'
import { CircuitJsonSchematicPartIdentity } from './CircuitJsonSchematicPartIdentity.mjs'
import { CircuitJsonSchematicSymbolMetadata as SymbolMetadata } from './CircuitJsonSchematicSymbolMetadata.mjs'
import { CircuitJsonSchematicTraceBuilder } from './CircuitJsonSchematicTraceBuilder.mjs'
import { CircuitJsonSourceComponentFtype } from './CircuitJsonSourceComponentFtype.mjs'
import { CircuitJsonSourceComponentMetadata } from './CircuitJsonSourceComponentMetadata.mjs'
import { CircuitJsonSourceComponentCanonicalizer } from './CircuitJsonSourceComponentCanonicalizer.mjs'
const Primitives = CircuitJsonModelAdapterPrimitives
const Elements = CircuitJsonModelAdapterElements

/** Share of the time that the objects take. The rest completes their list. */
const OBJECT_SHARE = 0.75

/** Shares of the time for the objects of a board that its parts, pads, and traces take. */
const PART_SHARE = 0.08
const PAD_SHARE = 0.25
const TRACE_SHARE = 0.3

/**
 * Converts between legacy renderer models and Circuit JSON element arrays.
 */
export class CircuitJsonModelAdapter {
    /**
     * Converts a renderer model to a Circuit JSON array.
     * @param {Record<string, unknown> | object[]} rendererModel
     * @returns {object[]}
     */
    static fromRendererModel(rendererModel) {
        if (CircuitJsonModelSchema.isModel(rendererModel)) {
            return CircuitJsonModelSchema.attach(rendererModel)
        }
        const model = rendererModel || {}
        const options = CircuitJsonModelProjectionContext.forBoard(
            model.pcb?.kicadBoard
        )
        const circuitJson = []
        const sourceFormat = Primitives.sourceFormat(model)
        const idScope = Primitives.idScope(model, sourceFormat)
        const projectMetadata = CircuitJsonModelAdapter.#appendProjectMetadata(
            circuitJson,
            model,
            sourceFormat
        )
        if (model.schematic) {
            WorkProgress.part(OBJECT_SHARE, () =>
                CircuitJsonModelAdapter.#appendSchematic(
                    circuitJson,
                    model,
                    idScope
                )
            )
        }
        if (model.pcb) {
            WorkProgress.part(OBJECT_SHARE, () =>
                CircuitJsonModelAdapter.#appendPcb(
                    circuitJson,
                    model,
                    idScope,
                    options
                )
            )
        }
        if (model.pcbLibrary) {
            CircuitJsonPcbLibraryBuilder.append(circuitJson, model, idScope)
        }
        if (model.schematicLibrary) {
            WorkProgress.part(OBJECT_SHARE, () =>
                CircuitJsonSchematicLibraryBuilder.append(
                    circuitJson,
                    model,
                    idScope
                )
            )
        }
        CircuitJsonPcbCopperLayerNames.apply(circuitJson)
        CircuitJsonModelAdapter.#appendBom(circuitJson, model, idScope)
        CircuitJsonSourceComponentCanonicalizer.normalize(circuitJson)
        CircuitJsonProjectMetadataBuilder.finalize(
            projectMetadata,
            circuitJson,
            model
        )
        CircuitJsonModelAdapter.#attachCompatibility(circuitJson, model)
        return CircuitJsonModelSchema.attach(circuitJson)
    }

    /**
     * Returns a renderer-compatible model for Circuit JSON parser output.
     * @param {object[] | Record<string, unknown>} circuitJson
     * @returns {Record<string, unknown>}
     */
    static toRendererModel(circuitJson) {
        if (
            circuitJson &&
            typeof circuitJson === 'object' &&
            !Array.isArray(circuitJson)
        ) {
            return circuitJson
        }
        if (
            circuitJson?.kind ||
            circuitJson?.schematic ||
            circuitJson?.pcb ||
            circuitJson?.pcbLibrary ||
            circuitJson?.project
        ) {
            return circuitJson
        }
        CircuitJsonModelSchema.assertModel(circuitJson)

        const metadata = circuitJson.find(
            (element) => element.type === 'source_project_metadata'
        )
        const hasPcb = circuitJson.some((element) =>
            String(element.type).startsWith('pcb_')
        )
        const hasSchematic = circuitJson.some((element) =>
            String(element.type).startsWith('schematic_')
        )

        return {
            schema: CircuitJsonModelSchema.CURRENT_SCHEMA_ID,
            kind: hasPcb ? 'pcb' : hasSchematic ? 'schematic' : 'project',
            fileType: 'CircuitJson',
            fileName: metadata?.name || 'circuit.json',
            summary: {
                title: metadata?.name || 'Circuit JSON',
                elementCount: circuitJson.length
            },
            diagnostics: [],
            circuitJson
        }
    }

    /**
     * Returns true when a value is a Circuit JSON model array.
     * @param {unknown} value
     * @returns {boolean}
     */
    static isCircuitJson(value) {
        return CircuitJsonModelSchema.isModel(value)
    }

    /**
     * Appends Circuit JSON project metadata.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} model
     * @param {string} sourceFormat
     * @returns {Record<string, unknown>}
     */
    static #appendProjectMetadata(circuitJson, model, sourceFormat) {
        const projectMetadata = {
            type: 'source_project_metadata',
            name:
                String(model.summary?.title || '').trim() ||
                Primitives.stripExtension(model.fileName) ||
                'Untitled circuit',
            software_used_string: sourceFormat
        }

        circuitJson.push(projectMetadata)
        return projectMetadata
    }

    /**
     * Appends schematic elements. A power symbol stands for a net and not for
     * a part, so it appears as the net label of its value and as graphics.
     * Every placed symbol is a schematic component of its own, and the units
     * of one part share the source component of the part.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} model
     * @param {string} idScope
     * @returns {void}
     */
    static #appendSchematic(circuitJson, model, idScope) {
        const schematic = model.schematic || {}
        const componentIds = new Map()
        const schematicComponentIds = new Map()
        const portIds = new Map()
        const portIdsByKey = new Map()
        const netIds = new Map()
        const labelNetIds = new Map()

        for (const {
            component,
            componentIndex,
            sourceComponentId,
            schematicComponentId,
            isFirstOfPart,
            partProperties
        } of CircuitJsonSchematicPartIdentity.of(
            schematic.components,
            idScope
        )) {
            componentIds.set(component, sourceComponentId)
            CircuitJsonModelAdapter.#indexSchematicComponent(
                componentIds,
                component,
                componentIndex,
                sourceComponentId
            )
            CircuitJsonModelAdapter.#indexSchematicComponent(
                schematicComponentIds,
                component,
                componentIndex,
                schematicComponentId
            )
            if (isFirstOfPart) {
                circuitJson.push({
                    // The type comes from what names the part. A description
                    // such as "LED driver" would name the wrong one.
                    ...CircuitJsonModelAdapter.#sourceComponent(
                        sourceComponentId,
                        { ...component, properties: undefined },
                        componentIndex
                    ),
                    ...CircuitJsonSourceComponentMetadata.fields({
                        ...component,
                        properties: partProperties
                    })
                })
            }
            circuitJson.push({
                type: 'schematic_component',
                schematic_component_id: schematicComponentId,
                source_component_id: sourceComponentId,
                center: Primitives.point(component.x, component.y),
                size: {
                    width: Primitives.number(component.width, 0),
                    height: Primitives.number(component.height, 0)
                },
                rotation: Primitives.number(component.rotation, 0),
                ...SymbolMetadata.fields(component.settings || {})
            })
        }

        const openPins = CircuitJsonSchematicPartIdentity.openPins(schematic)
        for (const {
            pin,
            pinIndex,
            sourceComponentId,
            sourcePortId
        } of CircuitJsonModelAdapter.#schematicPorts(
            circuitJson,
            schematic,
            componentIds,
            idScope
        )) {
            portIds.set(pin, sourcePortId)
            for (const key of CircuitJsonSchematicTraceBuilder.pinKeys(pin)) {
                portIdsByKey.set(key, sourcePortId)
            }
            circuitJson.push({
                type: 'source_port',
                source_port_id: sourcePortId,
                source_component_id: sourceComponentId,
                name: Primitives.string(
                    pin.name || pin.designator || pinIndex,
                    String(pinIndex + 1)
                ),
                ...Primitives.pinNumberField(pin.pinNumber || pin.designator),
                ...(openPins.has(pin) ? { do_not_connect: true } : {})
            })
            circuitJson.push({
                type: 'schematic_port',
                schematic_port_id: Primitives.id(idScope, [
                    'schematic_port',
                    sourcePortId
                ]),
                source_port_id: sourcePortId,
                center: CircuitJsonSchematicPartIdentity.pinPoint(pin),
                facing_direction: Primitives.facingDirection(pin) || 'right',
                ...CircuitJsonSchematicPartIdentity.pinDrawing(
                    pin,
                    CircuitJsonModelAdapter.#drawnComponentId(
                        pin,
                        schematicComponentIds
                    )
                )
            })
        }

        const nets = Primitives.array(schematic.nets)
        const distinctNetIds = CircuitJsonDistinctIds.byName(
            nets.map((net, netIndex) => net.name || netIndex),
            (name) => Primitives.sourceNetId(idScope, name)
        )
        for (const [netIndex, net] of nets.entries()) {
            const netName = Primitives.string(net.name, `NET_${netIndex + 1}`)
            const sourceNetId = distinctNetIds.get(net.name || netIndex)
            netIds.set(net.name, sourceNetId)
            netIds.set(netName, sourceNetId)
            for (const label of Primitives.array(net.labels)) {
                labelNetIds.set(label, sourceNetId)
            }
            Elements.appendMissingSourceNet(circuitJson, sourceNetId, netName)
        }

        const consumedSchematicSegments =
            CircuitJsonSchematicTraceBuilder.append(
                circuitJson,
                idScope,
                schematic,
                netIds,
                portIds,
                portIdsByKey
            )

        const graphicResult = CircuitJsonSchematicGraphicsBuilder.append(
            circuitJson,
            schematic,
            idScope,
            {
                componentIds: schematicComponentIds,
                consumedSegments: consumedSchematicSegments,
                labelNetIds,
                netIds,
                rendererModel: model
            }
        )
        CircuitJsonGeneratedAssetContext.attach(
            circuitJson,
            graphicResult.assets
        )
        if (graphicResult.diagnostics.length) {
            model.diagnostics = [
                ...Primitives.array(model.diagnostics),
                ...graphicResult.diagnostics
            ]
        }
    }

    /**
     * Appends PCB elements.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} model
     * @param {string} idScope
     * @param {object} options Projection options.
     * @returns {void}
     */
    static #appendPcb(circuitJson, model, idScope, options) {
        const pcb = model.pcb || {}
        const portPlacements = []
        const boardId = Primitives.id(idScope, ['pcb_board'])

        CircuitJsonModelAdapter.#appendPcbBoards(
            circuitJson,
            boardId,
            pcb,
            model,
            idScope
        )

        const sourceNetIds = CircuitJsonPcbNetBuilder.append(
            circuitJson,
            idScope,
            pcb
        )

        const parts = CircuitJsonPcbPartIdentity.of(pcb.components, idScope)
        const componentIds = CircuitJsonPcbPartIdentity.index(
            parts,
            'sourceComponentId'
        )
        const pcbComponentIds = CircuitJsonPcbPartIdentity.index(
            parts,
            'pcbComponentId'
        )
        WorkProgress.part(PART_SHARE, () => {
            for (const [partIndex, part] of parts.entries()) {
                CircuitJsonModelAdapter.#appendPcbPart(
                    circuitJson,
                    model,
                    idScope,
                    options,
                    part
                )
                WorkProgress.count(partIndex + 1, parts.length)
            }
        })

        const pads = Primitives.array(pcb.pads)
        const padOwners = CircuitJsonPcbPadBuilder.withSourcePorts(
            idScope,
            pads,
            pads.map((pad) =>
                CircuitJsonModelAdapter.#padOwner(
                    idScope,
                    pad,
                    componentIds,
                    pcbComponentIds
                )
            )
        )
        WorkProgress.part(PAD_SHARE, () => {
            for (const [padIndex, pad] of pads.entries()) {
                const portPlacement = CircuitJsonPcbPadBuilder.append(
                    circuitJson,
                    idScope,
                    pad,
                    padIndex,
                    padOwners[padIndex],
                    sourceNetIds
                )
                if (portPlacement) portPlacements.push(portPlacement)
                WorkProgress.count(padIndex + 1, pads.length)
            }
        })

        CircuitJsonPcbTextBuilder.append(circuitJson, idScope, pcb.texts, {
            ownerComponentIds: pcbComponentIds
        })

        WorkProgress.part(TRACE_SHARE, () =>
            CircuitJsonPcbTraceRouteBuilder.append(
                circuitJson,
                idScope,
                pcb,
                sourceNetIds,
                portPlacements
            )
        )
        CircuitJsonPcbCopperPourBuilder.append(
            circuitJson,
            idScope,
            pcb,
            sourceNetIds
        )
        CircuitJsonPcbKeepoutBuilder.append(
            circuitJson,
            idScope,
            pcb,
            pcbComponentIds
        )
        CircuitJsonPcbArtworkBuilder.append(
            circuitJson,
            idScope,
            pcb.drawings,
            {
                coordinateUnits: 'mil',
                ownerComponentIds: pcbComponentIds,
                sourceNetIds
            }
        )
        CircuitJsonPcbArtworkBuilder.append(
            circuitJson,
            idScope,
            pcb.kicadBoard?.drawings,
            {
                coordinateUnits: 'mm',
                ownerComponentIds: pcbComponentIds,
                sourceNetIds,
                idParts: ['native']
            }
        )

        for (const [viaIndex, via] of Primitives.array(pcb.vias).entries()) {
            CircuitJsonModelAdapter.#appendPcbVia(
                circuitJson,
                idScope,
                via,
                viaIndex,
                sourceNetIds
            )
        }
    }

    /**
     * Appends one placed part with its source component and its 3D model.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} model
     * @param {string} idScope
     * @param {object} options Projection options.
     * @param {{ component: Record<string, unknown>, componentIndex: number, name: string, sourceComponentId: string, pcbComponentId: string }} part Part with its ids.
     * @returns {void}
     */
    static #appendPcbPart(
        circuitJson,
        model,
        idScope,
        options,
        { component, componentIndex, name, sourceComponentId, pcbComponentId }
    ) {
        const source = CircuitJsonModelAdapter.#sourceComponent(
            sourceComponentId,
            component,
            componentIndex
        )
        if (KicadFootprintBody.omitted(component)) source.do_not_populate = true
        const body = KicadFootprintBody.measure(
            component,
            model.pcb?.kicadBoard?.footprints?.[componentIndex]
        )
        circuitJson.push(source)
        circuitJson.push({
            type: 'pcb_component',
            ...(body ? { fabrication_body: body } : {}),
            pcb_component_id: pcbComponentId,
            source_component_id: sourceComponentId,
            center: Primitives.milPoint(component.x, component.y),
            layer: Primitives.side(component.layer),
            rotation: Primitives.number(component.rotation, 0),
            width: Primitives.milNumber(
                component.width || component.widthMil,
                0
            ),
            height: Primitives.milNumber(
                component.height || component.heightMil,
                0
            )
        })
        CircuitJsonPcbCadComponentBuilder.append(circuitJson, {
            ...options,
            component,
            componentName: name,
            idScope,
            pcbComponentId,
            sourceComponentId,
            sourceFileName: model.fileName,
            rendererModel: model
        })
    }

    /**
     * Appends one PCB board element for each board of the file, followed by
     * its cutouts.
     * @param {object[]} circuitJson
     * @param {string} boardId Id of the first board.
     * @param {Record<string, unknown>} pcb Board model.
     * @param {Record<string, unknown>} model
     * @param {string} idScope
     * @returns {void}
     */
    static #appendPcbBoards(circuitJson, boardId, pcb, model, idScope) {
        const pieces = Primitives.array(pcb.boardPieces)
        const boards = pieces.length ? pieces : [pcb.boardOutline]
        const mask = KicadSolderMaskColor.fromBoard(pcb.kicadBoard)
        let cutoutIndex = 0

        boards.forEach((board, boardIndex) => {
            const id = boardIndex
                ? Primitives.id(idScope, ['pcb_board', boardIndex])
                : boardId
            circuitJson.push(
                CircuitJsonModelAdapter.#pcbBoard(id, board, model, mask)
            )

            for (const cutout of Primitives.array(board?.cutouts)) {
                const cutoutId = Primitives.id(idScope, [
                    'pcb_cutout',
                    cutoutIndex++
                ])
                const points = Primitives.array(cutout.points).map((point) =>
                    Primitives.milPoint(point.x, point.y)
                )
                if (points.length < 4) continue

                circuitJson.push({
                    type: 'pcb_cutout',
                    pcb_cutout_id: cutoutId,
                    pcb_board_id: id,
                    shape: 'polygon',
                    points
                })
            }
        })
    }

    /**
     * Builds one PCB board element.
     * @param {string} boardId Id of the board.
     * @param {Record<string, unknown>} boardOutline Outline of the board.
     * @param {Record<string, unknown>} model Renderer model.
     * @param {string|undefined} mask Shared solder mask color.
     * @returns {object}
     */
    static #pcbBoard(boardId, boardOutline, model, mask) {
        const widthMil =
            Primitives.number(boardOutline?.widthMil, null) ??
            Primitives.number(model.summary?.boardWidthMil, 0)
        const heightMil =
            Primitives.number(boardOutline?.heightMil, null) ??
            Primitives.number(model.summary?.boardHeightMil, 0)
        const minX = Primitives.number(boardOutline?.minX, 0)
        const minY = Primitives.number(boardOutline?.minY, 0)

        return {
            type: 'pcb_board',
            pcb_board_id: boardId,
            center: Primitives.milPoint(
                minX + widthMil / 2,
                minY + heightMil / 2
            ),
            width: Primitives.milNumber(widthMil, 0),
            height: Primitives.milNumber(heightMil, 0),
            thickness: Primitives.boardThickness(model),
            num_layers: CircuitJsonModelAdapter.#copperLayerCount(model),
            material: 'fr4',
            ...(mask && { solder_mask_color: mask }),
            outline: Primitives.outlinePoints(boardOutline),
            shape: 'rect'
        }
    }

    /**
     * Counts the copper layers of a board. The summary counts every layer of
     * the document.
     * @param {Record<string, unknown>} model Renderer model.
     * @returns {number}
     */
    static #copperLayerCount(model) {
        const copper = Primitives.array(model.pcb?.layers).filter(
            (layer) => layer?.isCopper === true
        )
        return copper.length || Primitives.number(model.summary?.layerCount, 2)
    }

    /**
     * Resolves the part that owns a pad.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {Map<string, string>} componentIds Source component lookup.
     * @param {Map<string, string>} pcbComponentIds PCB component lookup.
     * @returns {{ sourceComponentId: string, pcbComponentId: string }}
     */
    static #padOwner(idScope, pad, componentIds, pcbComponentIds) {
        return {
            sourceComponentId:
                componentIds.get(String(pad.componentIndex)) ||
                componentIds.get('0') ||
                Primitives.id(idScope, ['source_component', 'unassigned']),
            pcbComponentId:
                [
                    pad.componentIndex,
                    pad.footprintId,
                    pad.footprintReference,
                    pad.designator
                ]
                    .map((key) => pcbComponentIds.get(String(key ?? '')))
                    .find(Boolean) ||
                Primitives.id(idScope, [
                    'pcb_component',
                    pad.componentIndex ?? 'unassigned'
                ])
        }
    }

    /**
     * Appends one PCB via.
     * @param {object[]} circuitJson
     * @param {string} idScope
     * @param {Record<string, unknown>} via
     * @param {number} viaIndex
     * @param {Map<string, string>} sourceNetIds
     * @returns {void}
     */
    static #appendPcbVia(circuitJson, idScope, via, viaIndex, sourceNetIds) {
        const sourceNetId = Elements.sourceNetIdForPrimitive(
            circuitJson,
            idScope,
            via,
            sourceNetIds
        )
        const row = {
            type: 'pcb_via',
            pcb_via_id: Primitives.id(idScope, ['pcb_via', viaIndex]),
            x: Primitives.milNumber(via.x, 0),
            y: Primitives.milNumber(via.y, 0),
            outer_diameter: Primitives.milNumber(via.diameter, 0),
            hole_diameter: Primitives.milNumber(via.holeDiameter, 0),
            layers: Primitives.copperLayers(via)
        }
        if (sourceNetId) row.source_net_id = sourceNetId
        circuitJson.push(row)
    }

    /**
     * Appends BOM rows as source components when they are not already present.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} model
     * @param {string} idScope
     * @returns {void}
     */
    static #appendBom(circuitJson, model, idScope) {
        const existingComponentIds = new Set(
            circuitJson
                .filter((element) => element.type === 'source_component')
                .map((element) => element.source_component_id)
        )

        for (const [rowIndex, row] of Primitives.array(model.bom).entries()) {
            for (const designator of Primitives.array(row.designators)) {
                const sourceComponentId = Primitives.id(idScope, [
                    'source_component',
                    designator
                ])
                if (existingComponentIds.has(sourceComponentId)) continue
                existingComponentIds.add(sourceComponentId)
                const component = {
                    ...row,
                    designator,
                    value: row.value,
                    pattern: row.pattern,
                    source: row.source
                }
                circuitJson.push({
                    type: 'source_component',
                    source_component_id: sourceComponentId,
                    name: Primitives.string(designator, `BOM_${rowIndex + 1}`),
                    display_value: Primitives.string(row.value, ''),
                    footprint: Primitives.string(row.pattern, ''),
                    ...CircuitJsonSourceComponentMetadata.library(component),
                    ftype: CircuitJsonSourceComponentFtype.infer(component),
                    ...CircuitJsonSourceComponentMetadata.fields(component)
                })
            }
        }
    }

    /**
     * Lists the pins of the parts on a sheet with the part and the port id of
     * each. Pins of one part that share a name are told apart by their number.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} schematic
     * @param {Map<object, string>} componentIds
     * @param {string} idScope
     * @returns {{ pin: Record<string, unknown>, pinIndex: number, sourceComponentId: string, sourcePortId: string }[]}
     */
    static #schematicPorts(circuitJson, schematic, componentIds, idScope) {
        const ports = [...Primitives.array(schematic.pins).entries()]
            .filter(([, pin]) => !Primitives.isPowerSymbol(pin))
            .map(([pinIndex, pin]) => ({
                pin,
                pinIndex,
                sourceComponentId:
                    CircuitJsonModelAdapter.#sourceComponentIdForPin(
                        pin,
                        componentIds,
                        idScope,
                        circuitJson
                    )
            }))
        const sourcePortIds = CircuitJsonDistinctIds.assign(
            ports.map(({ pin, pinIndex, sourceComponentId }) => [
                Primitives.sourcePortId(
                    idScope,
                    pin,
                    pinIndex,
                    sourceComponentId
                ),
                Primitives.id(idScope, [
                    'source_port',
                    sourceComponentId,
                    pin.name,
                    pin.pinNumber || pin.designator || pinIndex
                ])
            ])
        )

        return ports.map((port, index) => ({
            ...port,
            sourcePortId: sourcePortIds[index]
        }))
    }

    /**
     * Returns a source component id for one schematic pin.
     * @param {Record<string, unknown>} pin
     * @param {Map<object, string>} componentIds
     * @param {string} idScope
     * @param {object[]} circuitJson
     * @returns {string}
     */
    static #sourceComponentIdForPin(pin, componentIds, idScope, circuitJson) {
        const existingSourceComponentId = [
            pin.ownerIndex,
            pin.ownerDesignator,
            pin.owner,
            pin.component,
            pin.componentDesignator
        ]
            .map(
                (key) => componentIds.get(key) || componentIds.get(String(key))
            )
            .find(Boolean)
        if (existingSourceComponentId) return existingSourceComponentId

        const designator =
            pin.designator ||
            pin.ownerDesignator ||
            pin.owner ||
            pin.componentDesignator ||
            pin.component
        if (designator) {
            const sourceComponentId = Primitives.id(idScope, [
                'source_component',
                designator
            ])
            if (
                !circuitJson.some(
                    (element) =>
                        element.type === 'source_component' &&
                        element.source_component_id === sourceComponentId
                )
            ) {
                circuitJson.push({
                    type: 'source_component',
                    source_component_id: sourceComponentId,
                    name: Primitives.string(designator, 'U?'),
                    ftype: CircuitJsonSourceComponentFtype.infer({
                        designator
                    })
                })
            }
            return sourceComponentId
        }

        return (
            [...componentIds.values()][0] ||
            Primitives.id(idScope, ['source_component', 'unassigned'])
        )
    }

    /**
     * Returns the placed symbol that draws one pin. A pin names its owner the
     * way the graphics of a symbol do, so it belongs to the symbol that draws
     * them. A pin without a known owner names none.
     * @param {Record<string, unknown>} pin
     * @param {Map<unknown, string>} schematicComponentIds Schematic component ids by lookup key.
     * @returns {string | undefined}
     */
    static #drawnComponentId(pin, schematicComponentIds) {
        return [pin.ownerIndex, pin.componentIndex, pin.ownerId]
            .map((key) => schematicComponentIds.get(String(key ?? '').trim()))
            .find(Boolean)
    }

    /**
     * Adds schematic component lookup keys for later pin ownership matching.
     * @param {Map<unknown, string>} componentIds Component ids by lookup key.
     * @param {Record<string, unknown>} component Schematic component.
     * @param {number} componentIndex Component index.
     * @param {string} sourceComponentId Source component id.
     * @returns {void}
     */
    static #indexSchematicComponent(
        componentIds,
        component,
        componentIndex,
        sourceComponentId
    ) {
        for (const key of [
            component.componentIndex,
            component.ownerIndex,
            component.index,
            componentIndex,
            component.designator,
            component.name,
            component.reference
        ]) {
            const normalized = String(key ?? '').trim()
            if (normalized) componentIds.set(normalized, sourceComponentId)
        }
    }

    /**
     * Builds a source component element.
     * @param {string} sourceComponentId
     * @param {Record<string, unknown>} component
     * @param {number} componentIndex
     * @returns {object}
     */
    static #sourceComponent(sourceComponentId, component, componentIndex) {
        return {
            type: 'source_component',
            source_component_id: sourceComponentId,
            name: Primitives.string(
                component.designator || component.name,
                `U${componentIndex + 1}`
            ),
            display_value: Primitives.string(
                component.value || component.comment,
                ''
            ),
            footprint: Primitives.string(
                component.pattern || component.footprint,
                ''
            ),
            ...CircuitJsonSourceComponentMetadata.library(component),
            ftype: CircuitJsonSourceComponentFtype.infer(component),
            ...CircuitJsonSourceComponentMetadata.fields(component)
        }
    }

    /**
     * Attaches legacy renderer model fields to a Circuit JSON array.
     * @param {object[]} circuitJson
     * @param {Record<string, unknown>} rendererModel
     * @returns {void}
     */
    static #attachCompatibility(circuitJson, rendererModel) {
        Object.assign(circuitJson, rendererModel)
        Object.defineProperty(circuitJson, 'rendererModel', {
            configurable: true,
            enumerable: false,
            value: rendererModel,
            writable: true
        })
    }
}
