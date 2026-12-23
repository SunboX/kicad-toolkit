// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { CircuitJsonKicadProjectPcbArtworkBuilder as ArtworkBuilder } from './CircuitJsonKicadProjectPcbArtworkBuilder.mjs'
import { CircuitJsonKicadProjectPcbBoardArtworkBuilder as BoardArtworkBuilder } from './CircuitJsonKicadProjectPcbBoardArtworkBuilder.mjs'
import { CircuitJsonKicadProjectPcbBoardGeometryBuilder as BoardGeometryBuilder } from './CircuitJsonKicadProjectPcbBoardGeometryBuilder.mjs'
import { CircuitJsonKicadProjectPcbCopperBuilder as CopperBuilder } from './CircuitJsonKicadProjectPcbCopperBuilder.mjs'
import { CircuitJsonKicadProjectPcbLayers as Layers } from './CircuitJsonKicadProjectPcbLayers.mjs'
import { CircuitJsonKicadProjectPcbModelBuilder as ModelBuilder } from './CircuitJsonKicadProjectPcbModelBuilder.mjs'
import { CircuitJsonKicadProjectPcbNetResolver as NetResolver } from './CircuitJsonKicadProjectPcbNetResolver.mjs'
import { CircuitJsonKicadProjectPcbPadBuilder as PadBuilder } from './CircuitJsonKicadProjectPcbPadBuilder.mjs'
import { CircuitJsonKicadProjectPcbRows as PcbRows } from './CircuitJsonKicadProjectPcbRows.mjs'
import { CircuitJsonKicadProjectPcbTextBuilder as TextBuilder } from './CircuitJsonKicadProjectPcbTextBuilder.mjs'
import { CircuitJsonKicadProjectPcbZoneBuilder as ZoneBuilder } from './CircuitJsonKicadProjectPcbZoneBuilder.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/** Version of the file format of KiCad 8, and the program that writes it. */
const FILE_FORMAT = [
    ['version', 20240108],
    ['generator', 'ecad_forge']
]

/** The same for KiCad 9, which has more user layers and copper without mask. */
const FILE_FORMAT_9 = [['version', 20241229], FILE_FORMAT[1]]

/**
 * Builds KiCad PCB and footprint-library S-expression nodes.
 */
export class CircuitJsonKicadProjectPcbBuilder {
    /**
     * Builds a PCB file root.
     * @param {object} context Export context.
     * @returns {Array}
     */
    static buildPcb(context) {
        return [
            'kicad_pcb',
            ...(Layers.furtherUserLayers(context).size ||
            CopperBuilder.isExposed(context)
                ? FILE_FORMAT_9
                : FILE_FORMAT),
            ['paper', 'A4'],
            Layers.tableNode(context),
            ['net', 0, ''],
            ...Array.from(context.netMap.entries()).map(([name, id]) => [
                'net',
                id,
                name
            ]),
            ...CircuitJsonKicadProjectPcbBuilder.pcbFootprints(context),
            ...CircuitJsonKicadProjectPcbBuilder.pcbSegments(context),
            ...CircuitJsonKicadProjectPcbBuilder.pcbVias(context),
            ...CircuitJsonKicadProjectPcbBuilder.copperZones(context),
            ...CircuitJsonKicadProjectPcbBuilder.keepoutZones(context),
            ...CircuitJsonKicadProjectPcbBuilder.boardGraphics(context)
        ]
    }

    /**
     * Builds placed PCB footprint nodes.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static pcbFootprints(context) {
        return context.footprintRows
            .filter((row) => row.pcbComponent)
            .map((row) =>
                CircuitJsonKicadProjectPcbBuilder.footprintNode(context, row, {
                    placed: true
                })
            )
    }

    /**
     * Builds footprint library archive entries.
     * @param {object} context Export context.
     * @param {string} basePath Archive base path.
     * @returns {{ path: string, bytes: Uint8Array, contentType: string }[]}
     */
    static footprintEntries(context, basePath) {
        return context.footprintRows.map((row) =>
            Utils.sexprEntry(
                Utils.joinPath(
                    basePath,
                    context.libraryName +
                        '.pretty/' +
                        row.footprintName +
                        '.kicad_mod'
                ),
                CircuitJsonKicadProjectPcbBuilder.footprintNode(context, row, {
                    placed: false
                }),
                'application/x-kicad-footprint'
            )
        )
    }

    /**
     * Builds one footprint node.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @param {{ placed: boolean }} options Footprint options.
     * @returns {Array}
     */
    static footprintNode(context, row, options) {
        if (!options.placed) {
            const libraryRow = PcbRows.libraryRow(context, row)
            const [kind, name, ...content] =
                CircuitJsonKicadProjectPcbBuilder.#footprint(
                    context,
                    libraryRow,
                    row.footprintName,
                    row.reference
                )
            // KiCad takes a file without a version for one of version 5, whose
            // arcs state other points, and does not open it.
            return [
                kind,
                name,
                ...(CopperBuilder.isExposed(context, libraryRow)
                    ? FILE_FORMAT_9
                    : FILE_FORMAT),
                ...content,
                ...CircuitJsonKicadProjectPcbBuilder.#copperNodes(
                    context,
                    libraryRow,
                    true
                )
            ]
        }
        return [
            ...CircuitJsonKicadProjectPcbBuilder.#footprint(
                context,
                row,
                Metadata.footprintLibId(context, row),
                row.referenceDesignator || row.reference
            ),
            ...CircuitJsonKicadProjectPcbBuilder.#copperNodes(
                context,
                row,
                false
            )
        ]
    }

    /**
     * Builds the copper that a footprint draws besides its pads.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @param {boolean} isLibrary Whether the footprint lies in a library.
     * @returns {Array[]}
     */
    static #copperNodes(context, row, isLibrary) {
        return CopperBuilder.nodes(context, row, {
            isLibrary,
            segments: (trace) =>
                CircuitJsonKicadProjectPcbBuilder.traceSegments(context, trace)
        })
    }

    /**
     * Builds one footprint node at the place of its component.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @param {string} name Footprint name.
     * @param {string} reference Text of the reference field.
     * @returns {Array}
     */
    static #footprint(context, row, name, reference) {
        const component = row.pcbComponent || {}
        const center = Utils.point(component) || { x: 0, y: 0 }
        const metadata = Metadata.footprintMetadata(row)
        const isBottom =
            Utils.side(metadata.layer || component.layer) === 'bottom'
        const texts = ArtworkBuilder.fieldTexts(context, row)

        return [
            'footprint',
            name,
            ['layer', isBottom ? 'B.Cu' : 'F.Cu'],
            [
                'at',
                center.x,
                Utils.round(-center.y),
                Utils.number(component.rotation, 0)
            ],
            ['uuid', Utils.uuid('fp:' + row.sourceId)],
            ...Metadata.footprintPropertyNodes(
                [
                    {
                        name: 'Reference',
                        value: reference,
                        ...CircuitJsonKicadProjectPcbBuilder.#fieldPlace(
                            context,
                            component,
                            texts.reference,
                            { y: -1.5, layer: 'SilkS' }
                        )
                    },
                    {
                        name: 'Value',
                        value: row.value,
                        ...CircuitJsonKicadProjectPcbBuilder.#fieldPlace(
                            context,
                            component,
                            texts.value,
                            { y: 1.5, layer: 'Fab' }
                        )
                    },
                    ...Metadata.supplierPartNumberPropertyRows(
                        row.sourceComponent
                    )
                ],
                metadata
            ),
            ...Metadata.footprintAttributeNodes(row),
            ...Metadata.footprintEmbeddedFontNodes(row),
            ...CircuitJsonKicadProjectPcbBuilder.padNodes(context, row),
            ...ArtworkBuilder.nodes(context, row),
            ...ZoneBuilder.footprintKeepoutNodes(PcbRows.owned(context, row)),
            ...ModelBuilder.modelNodes(context, row)
        ]
    }

    /**
     * Resolves the place and the look of a footprint field. A field without a
     * drawn text lies beside the origin of its footprint. It is hidden when the
     * document tells which texts show fields.
     * @param {object} context Export context.
     * @param {object} component PCB component row.
     * @param {object | undefined} element Text that shows the field.
     * @param {{ y: number, layer: string }} fallback Place without a text.
     * @returns {object}
     */
    static #fieldPlace(context, component, element, fallback) {
        if (element) {
            const at = TextBuilder.footprintPlace(component, element)
            return {
                at: [at.x, at.y, at.rotation],
                layer: ArtworkBuilder.layer(component, element),
                unlocked: TextBuilder.isUnlocked(element),
                knockout: TextBuilder.isKnockout(element),
                ...TextBuilder.style(element)
            }
        }
        const isBottom = Utils.side(component.layer) === 'bottom'
        return {
            at: [0, fallback.y, Utils.number(component.rotation, 0)],
            layer: (isBottom ? 'B.' : 'F.') + fallback.layer,
            hidden: context.pcbRows.namesFields,
            ...(isBottom ? { justify: ['mirror'] } : {})
        }
    }

    /**
     * Builds pad nodes for one component.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {Array[]}
     */
    static padNodes(context, row) {
        if (row.standalonePad) {
            return [
                PadBuilder.padNode(
                    context,
                    row.pcbComponent || {},
                    row.standalonePad,
                    0
                )
            ]
        }

        return PadBuilder.componentPadNodes(context, row)
    }

    /**
     * Builds routed segment nodes.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static pcbSegments(context) {
        const segments = []
        for (const trace of context.elements.filter(
            (element) =>
                element?.type === 'pcb_trace' &&
                !CopperBuilder.isDrawn(context, element)
        )) {
            segments.push(
                ...CircuitJsonKicadProjectPcbBuilder.traceSegments(
                    context,
                    trace
                )
            )
        }
        return segments
    }

    /**
     * Builds segments for one trace.
     * @param {object} context Export context.
     * @param {object} trace Trace element.
     * @returns {Array[]}
     */
    static traceSegments(context, trace) {
        const route = Array.isArray(trace.route) ? trace.route : []
        const segments = []
        const netName = NetResolver.netName(context, trace)
        let lastKnownLayer =
            CircuitJsonKicadProjectPcbBuilder.routePointLayer(
                route[0],
                'start'
            ) || trace.layer

        for (let index = 0; index < route.length - 1; index += 1) {
            const startPoint = route[index]
            const endPoint = route[index + 1]
            const start = CircuitJsonKicadProjectPcbBuilder.routePointPosition(
                startPoint,
                'start'
            )
            const end = CircuitJsonKicadProjectPcbBuilder.routePointPosition(
                endPoint,
                'end'
            )
            if (!start || !end) continue
            if (start.x === end.x && start.y === end.y) continue
            const startLayer =
                CircuitJsonKicadProjectPcbBuilder.routePointLayer(
                    startPoint,
                    'start'
                )
            const endLayer = CircuitJsonKicadProjectPcbBuilder.routePointLayer(
                endPoint,
                'end'
            )
            const layer =
                startLayer || endLayer || lastKnownLayer || trace.layer
            segments.push([
                'segment',
                ['start', start.x, -start.y],
                ['end', end.x, -end.y],
                [
                    'width',
                    Utils.number(
                        CircuitJsonKicadProjectPcbBuilder.routePointWidth(
                            startPoint
                        ) ??
                            CircuitJsonKicadProjectPcbBuilder.routePointWidth(
                                endPoint
                            ) ??
                            trace.width,
                        0.25
                    )
                ],
                ...Layers.copperNodes(layer, trace),
                ['net', netName ? context.netMap.get(netName) || 0 : 0],
                ['uuid', Utils.uuid('segment:' + (trace.pcb_trace_id || index))]
            ])
            lastKnownLayer = endLayer || startLayer || lastKnownLayer
        }

        return segments
    }

    /**
     * Builds via nodes.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static pcbVias(context) {
        const byPlace = new Map()
        const rows = []
        for (const row of [
            ...context.elements
                .filter((element) => element?.type === 'pcb_via')
                .map((via, index) => ({ via, index })),
            ...CircuitJsonKicadProjectPcbBuilder.routeViaRows(context)
        ]) {
            const net = NetResolver.netName(context, row.via)
            const key = CircuitJsonKicadProjectPcbBuilder.viaPlaceKey(row.via)
            const samePlace = byPlace.get(key) || []
            const layers = CircuitJsonKicadProjectPcbBuilder.viaLayers(row.via)
            // One of two rows for a hole often does not know the net, and a
            // route may name only the layers that it connects.
            const known = samePlace.find(
                (entry) =>
                    (!entry.net || !net || entry.net === net) &&
                    (Layers.covers(entry.layers, layers) ||
                        Layers.covers(layers, entry.layers))
            )
            if (known) {
                known.net ||= net
                if (!Layers.covers(known.layers, layers)) {
                    Object.assign(known, { via: row.via, layers })
                }
                continue
            }
            const entry = { ...row, net, layers }
            byPlace.set(key, [...samePlace, entry])
            rows.push(entry)
        }
        return rows.map(({ via, index, net }) =>
            CircuitJsonKicadProjectPcbBuilder.viaNode(
                context,
                net ? { ...via, net } : via,
                index
            )
        )
    }

    /**
     * Builds route-defined via rows.
     * @param {object} context Export context.
     * @returns {{ via: object, index: number }[]}
     */
    static routeViaRows(context) {
        return context.elements
            .filter((element) => element?.type === 'pcb_trace')
            .flatMap((trace) =>
                (Array.isArray(trace.route) ? trace.route : [])
                    .filter((entry) => entry?.route_type === 'via')
                    .map((entry, index) => ({
                        via: {
                            ...entry,
                            type: 'pcb_via',
                            pcb_via_id:
                                (trace.pcb_trace_id || 'trace') +
                                ':via:' +
                                index,
                            net: NetResolver.netName(context, trace)
                        },
                        index
                    }))
            )
    }

    /**
     * Builds one via node.
     * @param {object} context Export context.
     * @param {object} via Via element.
     * @param {number} index Via index.
     * @returns {Array}
     */
    static viaNode(context, via, index) {
        const point = Utils.point(via) || { x: 0, y: 0 }
        const netName = NetResolver.netName(context, via)
        const layers = CircuitJsonKicadProjectPcbBuilder.viaLayers(via)
        const isThrough = layers[0] === 'F.Cu' && layers[1] === 'B.Cu'

        return [
            'via',
            // Without this word KiCad lets every via go through the board.
            ...(isThrough ? [] : ['blind']),
            ['at', point.x, -point.y],
            ['size', Utils.number(via.outer_diameter ?? via.diameter, 0.8)],
            ['drill', Utils.number(via.hole_diameter, 0.4)],
            ['layers', ...layers],
            ['net', netName ? context.netMap.get(netName) || 0 : 0],
            ['uuid', Utils.uuid('via:' + (via.pcb_via_id || index))]
        ]
    }

    /**
     * Builds the key of the hole that a via row describes.
     * @param {object} via Via element.
     * @returns {string}
     */
    static viaPlaceKey(via) {
        const point = Utils.point(via) || { x: 0, y: 0 }
        return [
            Utils.round(point.x),
            Utils.round(point.y),
            Utils.number(via.outer_diameter ?? via.diameter, 0.8),
            Utils.number(via.hole_diameter, 0.4)
        ].join(':')
    }

    /**
     * Resolves a route point position.
     * @param {object} point Route point.
     * @param {'start' | 'end'} role Segment role.
     * @returns {{ x: number, y: number } | null}
     */
    static routePointPosition(point, role) {
        const direct = Utils.point(point)
        if (direct) return direct
        if (!point) return null
        if (point.route_type === 'through_pad') {
            return (
                Utils.point(role === 'start' ? point.start : point.end) ||
                Utils.point(point.center)
            )
        }
        return Utils.point(role === 'start' ? point.start : point.end)
    }

    /**
     * Resolves a route point layer.
     * @param {object} point Route point.
     * @param {'start' | 'end'} role Segment role.
     * @returns {unknown}
     */
    static routePointLayer(point, role) {
        if (!point) return ''
        const layer = CircuitJsonKicadProjectPcbBuilder.#namedPointLayer(
            point,
            role
        )
        const stated =
            point.route_type === 'via'
                ? point.source_layers?.[role === 'start' ? 1 : 0]
                : point.source_layer
        return Layers.exact(layer, stated)
    }

    /**
     * Resolves the layer that a route point names.
     * @param {object} point Route point.
     * @param {'start' | 'end'} role Segment role.
     * @returns {unknown}
     */
    static #namedPointLayer(point, role) {
        if (point.route_type === 'through_pad') {
            return role === 'start'
                ? point.end_layer || point.to_layer || point.layer
                : point.start_layer || point.from_layer || point.layer
        }
        if (point.route_type === 'via') {
            return role === 'start'
                ? point.to_layer || point.end_layer || point.layer
                : point.from_layer || point.start_layer || point.layer
        }
        return point.layer || point.start_layer || point.end_layer
    }

    /**
     * Resolves a route point width.
     * @param {object} point Route point.
     * @returns {unknown}
     */
    static routePointWidth(point) {
        return point?.width ?? point?.trace_width ?? point?.stroke_width
    }

    /**
     * Builds board outline graphics.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static boardGraphics(context) {
        return [
            ...BoardGeometryBuilder.nodes(context),
            ...CircuitJsonKicadProjectPcbBuilder.lineGraphics(context),
            ...TextBuilder.boardNodes(
                context,
                CircuitJsonKicadProjectPcbBuilder.graphicLayer
            ),
            ...BoardArtworkBuilder.nodes(context),
            ...CopperBuilder.boardNodes(context, (trace) =>
                CircuitJsonKicadProjectPcbBuilder.traceSegments(context, trace)
            )
        ]
    }

    /**
     * Builds copper zone nodes.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static copperZones(context) {
        return ZoneBuilder.nodes(context, {
            isIncluded: (element) => !CopperBuilder.isDrawn(context, element),
            copperLayer: Layers.copper,
            netName: NetResolver.netName
        })
    }

    /**
     * Builds PCB keepout zone nodes.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static keepoutZones(context) {
        return ZoneBuilder.keepoutNodes(context)
    }

    /**
     * Builds board cutout graphics.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static cutoutGraphics(context) {
        return BoardGeometryBuilder.cutoutGraphics(context)
    }

    /**
     * Builds PCB line graphics.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static lineGraphics(context) {
        return [
            'pcb_silkscreen_line',
            'pcb_note_line',
            'pcb_fabrication_note_line'
        ].flatMap((type) =>
            context.elements
                .filter(
                    (element) =>
                        element?.type === type &&
                        !Utils.text(element.pcb_component_id) &&
                        !Utils.text(element.source_component_id)
                )
                .map((element, index) =>
                    CircuitJsonKicadProjectPcbBuilder.lineGraphic(
                        element,
                        index
                    )
                )
                .filter(Boolean)
        )
    }

    /**
     * Builds one PCB line graphic.
     * @param {object} element Line element.
     * @param {number} index Line index.
     * @returns {Array | null}
     */
    static lineGraphic(element, index) {
        const start = Utils.point({
            x: element.x1 ?? element.start?.x,
            y: element.y1 ?? element.start?.y
        })
        const end = Utils.point({
            x: element.x2 ?? element.end?.x,
            y: element.y2 ?? element.end?.y
        })
        if (!start || !end) return null
        return [
            'gr_line',
            ['start', start.x, -start.y],
            ['end', end.x, -end.y],
            [
                'stroke',
                ['width', Utils.number(element.width, 0.15)],
                ['type', 'solid']
            ],
            ['layer', CircuitJsonKicadProjectPcbBuilder.graphicLayer(element)],
            [
                'uuid',
                Utils.uuid('line:' + (element.pcb_silkscreen_line_id || index))
            ]
        ]
    }

    /**
     * Resolves the two KiCad layers at which a via ends.
     * @param {object} via Via element.
     * @returns {string[]}
     */
    static viaLayers(via) {
        const layers = Array.isArray(via.layers) ? via.layers : []
        const resolvedLayers = layers.length
            ? layers
            : [via.from_layer, via.to_layer].filter(Boolean)
        return Layers.ends(resolvedLayers, via.source_layers)
    }

    /**
     * Resolves a KiCad graphic layer.
     * @param {object} element Graphic element.
     * @returns {string}
     */
    static graphicLayer(element) {
        const stated = Layers.stated(element)
        if (stated) return stated
        const text = Utils.text(element.layer).toLowerCase()
        const type = Utils.text(element.type).toLowerCase()
        if (type === 'pcb_copper_text') return Layers.copper(element.layer)
        if (
            text.includes('dwgs') ||
            text.includes('drawing') ||
            text.includes('user') ||
            (type.includes('note') && !type.includes('fabrication'))
        ) {
            return 'Dwgs.User'
        }
        if (text.includes('bottom') || text.startsWith('b.')) {
            if (text.includes('silk')) return 'B.SilkS'
            if (text.includes('fab')) return 'B.Fab'
            return 'B.Cu'
        }
        if (text.includes('silk')) return 'F.SilkS'
        if (text.includes('fab')) return 'F.Fab'
        if (text.includes('edge')) return 'Edge.Cuts'
        return 'F.Cu'
    }
}
