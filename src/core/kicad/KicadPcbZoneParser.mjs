// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbSlitOutline as SlitOutline } from './CircuitJsonKicadProjectPcbSlitOutline.mjs'
import { KicadFootprintTransform } from './KicadFootprintTransform.mjs'
import { KicadItemId } from './KicadItemId.mjs'
import { KicadLayerResolver } from './KicadLayerResolver.mjs'
import { KicadPcbPointListParser } from './KicadPcbPointListParser.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

/**
 * Parses KiCad filled zone polygons.
 */
export class KicadPcbZoneParser {
    /**
     * Parses zone-level semantic metadata without projecting it into copper.
     * The zones of the board come first. Those of footprints follow and name
     * the index of their footprint. Only newer files store local zone outlines.
     * @param {Array} root KiCad board root node.
     * @param {object} netResolver Net resolver.
     * @returns {object[]}
     */
    static parseZoneSemantics(root, netResolver) {
        // FIRST_FP_AFFINE_TRANSFORM changed only the outlines, not the
        // filled polygons. Earlier files already store board coordinates.
        const local =
            SExpressionTree.numberValue(
                SExpressionTree.child(root, 'version'),
                0
            ) >= 20260616
        const partZones = SExpressionTree.children(root, [
            'footprint',
            'module'
        ]).flatMap((footprint, footprintIndex) =>
            SExpressionTree.children(footprint, 'zone').map((node) => ({
                node,
                footprintIndex,
                transform: local
                    ? KicadFootprintTransform.read(footprint)
                    : undefined
            }))
        )
        return [
            ...SExpressionTree.children(root, 'zone').map((node) => ({ node })),
            ...partZones
        ].map(({ node, footprintIndex, transform }, zoneIndex) =>
            parseZoneSemanticRow(
                node,
                zoneIndex,
                footprintIndex,
                netResolver,
                transform
            )
        )
    }

    /**
     * Tells whether a zone lies on copper. A zone without a stated layer counts
     * as copper.
     * @param {{ layerKey?: string, layerKeys?: string[], layer?: string }} zone Semantic row of a zone.
     * @returns {boolean}
     */
    static isOnCopper(zone) {
        const layers = [
            ...(zone?.layerKeys || []),
            zone?.layerKey || zone?.layer
        ].filter(Boolean)
        return (
            layers.length === 0 ||
            layers.some((layer) => KicadLayerResolver.isCopperLayer(layer))
        )
    }

    /**
     * Parses one zone node into filled polygon models. KiCad also fills zones
     * on the silkscreen, the solder mask, and other layers beside the copper.
     * Such an area is a drawing on its layer: it conducts nothing, has no net,
     * and looks like a polygon drawn there.
     * @param {Array} node Zone node.
     * @param {number} zoneIndex Zone index.
     * @param {object} netResolver Net resolver.
     * @returns {object[]}
     */
    static parseZone(node, zoneIndex, netResolver) {
        const zoneLayer = SExpressionTree.textValue(
            SExpressionTree.child(node, 'layer')
        )
        const net = netResolver.resolveNode(
            SExpressionTree.child(node, 'net'),
            SExpressionTree.textValue(SExpressionTree.child(node, 'net_name'))
        )
        return SExpressionTree.children(node, 'filled_polygon')
            .map((polygonNode, polygonIndex) => {
                const layer =
                    SExpressionTree.textValue(
                        SExpressionTree.child(polygonNode, 'layer')
                    ) || zoneLayer
                const contours = parsePolygonContours(polygonNode)
                const area = {
                    id: `board:zone:${zoneIndex}:${polygonIndex}`,
                    ownerId: 'board',
                    sourceType: 'zone',
                    layer,
                    side: KicadLayerResolver.sideFromLayer(layer),
                    strokeWidth: 0,
                    fill: true
                }
                if (!KicadLayerResolver.isCopperLayer(layer)) {
                    return {
                        ...area,
                        type: 'polygon',
                        material: 'silk',
                        points: joinContours(contours)
                    }
                }
                return {
                    ...area,
                    type: 'zone',
                    material: 'copper',
                    ...net,
                    hatch: parseHatch(SExpressionTree.child(node, 'hatch')),
                    connectPads: parseConnectPads(
                        SExpressionTree.child(node, 'connect_pads')
                    ),
                    minThickness: optionalNumber(
                        SExpressionTree.child(node, 'min_thickness')
                    ),
                    fillPolicy: parseFillPolicy(
                        SExpressionTree.child(node, 'fill')
                    ),
                    points: contours[0] || [],
                    contours
                }
            })
            .filter((zone) => zone.points.length > 0)
    }
}

/**
 * Builds one zone semantic row.
 * @param {Array} node Zone node.
 * @param {number} zoneIndex Zone index.
 * @param {number | undefined} footprintIndex Position of the footprint that owns the zone.
 * @param {object} netResolver Net resolver.
 * @param {object} [transform] Placement for a footprint-local outline.
 * @returns {object}
 */
function parseZoneSemanticRow(
    node,
    zoneIndex,
    footprintIndex,
    netResolver,
    transform
) {
    const layerKey = SExpressionTree.textValue(
        SExpressionTree.child(node, 'layer')
    )
    const net = netResolver.resolveNode(
        SExpressionTree.child(node, 'net'),
        SExpressionTree.textValue(SExpressionTree.child(node, 'net_name'))
    )
    const keepoutTargets = parseKeepoutTargets(
        SExpressionTree.child(node, 'keepout')
    )
    // KiCad cuts every outline after the first one out of the zone.
    const [points = [], ...holes] = SExpressionTree.children(
        node,
        'polygon'
    ).map((polygon) =>
        KicadPcbPointListParser.parsePoints(
            SExpressionTree.child(polygon, 'pts'),
            transform
        )
    )

    return stripEmpty({
        zoneIndex,
        footprintIndex,
        uuid: KicadItemId.of(node),
        name: SExpressionTree.textValue(SExpressionTree.child(node, 'name')),
        layerKey,
        layerKeys: parseLayerKeys(SExpressionTree.child(node, 'layers')),
        netName: net.netName || '',
        netIndex: net.netIndex,
        hatch: parseHatch(SExpressionTree.child(node, 'hatch')),
        connectPads: parseConnectPads(
            SExpressionTree.child(node, 'connect_pads')
        ),
        minThickness: optionalNumber(
            SExpressionTree.child(node, 'min_thickness')
        ),
        fillPolicy: parseFillPolicy(SExpressionTree.child(node, 'fill')),
        priority: SExpressionTree.numberValue(
            SExpressionTree.child(node, 'priority'),
            0
        ),
        points,
        holes: holes.length ? holes : undefined,
        keepoutTargets,
        isKeepout: Object.values(keepoutTargets).some(Boolean)
    })
}

/**
 * Lists the layers of a zone that names several.
 * @param {Array | undefined} node Layers node.
 * @returns {string[] | undefined}
 */
function parseLayerKeys(node) {
    if (!node) return undefined
    return scalarStrings(node).flatMap((layer) =>
        layer === 'F&B.Cu' ? ['F.Cu', 'B.Cu'] : [layer]
    )
}

/**
 * Parses zone hatch metadata.
 * @param {Array | undefined} node Hatch node.
 * @returns {object | undefined}
 */
function parseHatch(node) {
    if (!node) return undefined
    return stripEmpty({
        style: String(node[1] || ''),
        pitch: optionalNumber(node[2])
    })
}

/**
 * Parses zone pad connection metadata.
 * @param {Array | undefined} node Connect-pads node.
 * @returns {object | undefined}
 */
function parseConnectPads(node) {
    if (!node) return undefined
    return stripEmpty({
        mode: scalarStrings(node)[0] || '',
        clearance: optionalNumber(SExpressionTree.child(node, 'clearance'))
    })
}

/**
 * Parses zone fill policy metadata.
 * @param {Array | undefined} node Fill node.
 * @returns {object | undefined}
 */
function parseFillPolicy(node) {
    if (!node) return undefined
    const modeNode = SExpressionTree.child(node, 'mode')
    const scalarMode = scalarStrings(node)[0] || ''
    return stripEmpty({
        mode: SExpressionTree.textValue(modeNode, scalarMode || 'solid'),
        thermalGap: optionalNumber(SExpressionTree.child(node, 'thermal_gap')),
        thermalBridgeWidth: optionalNumber(
            SExpressionTree.child(node, 'thermal_bridge_width')
        ),
        arcSegments: optionalNumber(
            SExpressionTree.child(node, 'arc_segments')
        ),
        smoothing: SExpressionTree.textValue(
            SExpressionTree.child(node, 'smoothing')
        ),
        radius: optionalNumber(SExpressionTree.child(node, 'radius')),
        islandRemovalMode: SExpressionTree.textValue(
            SExpressionTree.child(node, 'island_removal_mode')
        ),
        islandAreaMin: optionalNumber(
            SExpressionTree.child(node, 'island_area_min')
        )
    })
}

/**
 * Lists direct scalar strings after a node name.
 * @param {Array | undefined} node Node.
 * @returns {string[]}
 */
function scalarStrings(node) {
    if (!Array.isArray(node)) return []
    return node
        .slice(1)
        .filter((value) => !Array.isArray(value))
        .map(String)
}

/**
 * Parses keepout target flags. KiCad forbids tracks and vias in a rule area
 * whose file does not mention them, and allows everything else.
 * @param {Array | undefined} node Keepout node.
 * @returns {Record<string, boolean>}
 */
function parseKeepoutTargets(node) {
    if (!node) return {}
    return {
        tracks: true,
        vias: true,
        pads: false,
        copperpour: false,
        footprints: false,
        ...Object.fromEntries(
            SExpressionTree.children(node).map((entry) => [
                String(entry[0] || ''),
                String(entry[1] || '') === 'not_allowed'
            ])
        )
    }
}

/**
 * Parses all point contours from a filled polygon node.
 * @param {Array} polygonNode Filled polygon node.
 * @returns {{ x: number, y: number }[][]}
 */
function parsePolygonContours(polygonNode) {
    return SExpressionTree.children(polygonNode, 'pts')
        .map(parsePoints)
        .filter((points) => points.length > 0)
}

/**
 * Joins the contours of an area into one outline, since a drawn polygon has no
 * holes of its own.
 * @param {{ x: number, y: number }[][]} contours Outline, then its holes.
 * @returns {{ x: number, y: number }[]}
 */
function joinContours([outline = [], ...holes]) {
    return holes.length ? SlitOutline.points(outline, holes) : outline
}

/**
 * Parses a KiCad pts node.
 * @param {Array} node Points node.
 * @returns {{ x: number, y: number }[]}
 */
function parsePoints(node) {
    return SExpressionTree.children(node, 'xy').map((entry) => ({
        x: SExpressionTree.numberValue(entry[1], 0),
        y: SExpressionTree.numberValue(entry[2], 0)
    }))
}

/**
 * Parses an optional number from a node or scalar.
 * @param {Array | unknown} value Candidate value.
 * @returns {number | undefined}
 */
function optionalNumber(value) {
    if (value === undefined || value === null) return undefined
    const source = Array.isArray(value) ? value[1] : value
    const parsed = Number(source)
    return Number.isFinite(parsed) ? parsed : undefined
}

/**
 * Removes undefined and empty string fields.
 * @param {Record<string, unknown>} value Candidate object.
 * @returns {Record<string, unknown>}
 */
function stripEmpty(value) {
    return Object.fromEntries(
        Object.entries(value || {}).filter(([, entryValue]) => {
            return entryValue !== undefined && entryValue !== ''
        })
    )
}
