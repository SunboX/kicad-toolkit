// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'
import { KicadFootprintTransform } from './KicadFootprintTransform.mjs'
import { KicadLayerResolver } from './KicadLayerResolver.mjs'
import { KicadPcbAnnotationParser } from './KicadPcbAnnotationParser.mjs'
import { KicadPcbPointListParser } from './KicadPcbPointListParser.mjs'
import { KicadRectangle } from './KicadRectangle.mjs'
import { KicadPcbShapeStyle } from './KicadPcbShapeStyle.mjs'
import { KicadPcbTextBoxLayout } from './KicadPcbTextBoxLayout.mjs'
import { KicadPcbTextBoxMetadata } from './KicadPcbTextBoxMetadata.mjs'
import { KicadPcbTextTurn } from './KicadPcbTextTurn.mjs'
import { KicadPcbUprightText } from './KicadPcbUprightText.mjs'
import { KicadPcbZoneParser } from './KicadPcbZoneParser.mjs'
import { KicadTextFont } from './KicadTextFont.mjs'

const graphicNodeNames = new Set([
    'gr_line',
    'gr_rect',
    'gr_bbox',
    'gr_circle',
    'gr_arc',
    'gr_poly',
    'gr_curve',
    'gr_vector',
    'fp_line',
    'fp_rect',
    'fp_circle',
    'fp_arc',
    'fp_poly',
    'fp_curve'
])
const textBoxNodeNames = new Set(['gr_text_box', 'fp_text_box'])

// Size of KiCad texts, in millimeters, when a file states none.

/**
 * Parses KiCad PCB graphics and routed copper primitives.
 */
export class KicadPcbDrawingParser {
    /**
     * Parses board-owned graphic items.
     * @param {Array} root KiCad board root node.
     * @param {object} netResolver Net resolver.
     * @returns {{ drawings: object[], texts: object[], groups: object[], generatedItems: object[] }}
     */
    static parseBoardItems(root, netResolver) {
        const context = {
            ownerId: 'board',
            transform: { x: 0, y: 0, rotation: 0 },
            fallbackSide: 'both',
            netResolver
        }
        const parsed = children(root).flatMap((entry, index) => {
            return parseVisibleItem(entry, index, context)
        })

        return {
            drawings: parsed.flatMap((item) => item.drawings),
            texts: parsed.flatMap((item) => item.texts),
            groups: children(root, 'group').map((node, index) =>
                parseGroup(node, index, 'board')
            ),
            generatedItems: children(root, 'generated').map((node, index) =>
                parseGeneratedItem(node, index, 'board')
            )
        }
    }

    /**
     * Parses footprint-owned graphic items.
     * @param {Array} node Footprint node.
     * @param {{ ownerId: string, transform: object, fallbackSide: string, netResolver: object }} context
     * @returns {{ drawings: object[], texts: object[], groups: object[], generatedItems: object[] }}
     */
    static parseFootprintItems(node, context) {
        const parsed = children(node).flatMap((entry, index) => {
            return parseVisibleItem(entry, index, {
                ...context,
                isInFootprint: true
            })
        })

        return {
            drawings: parsed.flatMap((item) => item.drawings),
            texts: parsed.flatMap((item) => item.texts),
            groups: children(node, 'group').map((groupNode, index) =>
                parseGroup(groupNode, index, context.ownerId)
            ),
            generatedItems: children(node, 'generated').map(
                (generatedNode, index) =>
                    parseGeneratedItem(generatedNode, index, context.ownerId)
            )
        }
    }

    /**
     * Parses routed copper primitives and the filled areas of all layers.
     * @param {Array} root KiCad board root node.
     * @param {object} netResolver Net resolver.
     * @returns {object[]}
     */
    static parseCopperDrawings(root, netResolver) {
        return [
            ...children(root, 'zone').flatMap((node, index) =>
                KicadPcbZoneParser.parseZone(node, index, netResolver)
            ),
            ...children(root, 'segment').map((node, index) =>
                parseSegment(node, index, netResolver)
            ),
            ...children(root, 'arc')
                .map((node, index) => parseCopperArc(node, index, netResolver))
                .filter(Boolean),
            ...children(root, 'via').map((node, index) =>
                parseVia(node, index, netResolver)
            )
        ]
    }

    /**
     * Returns representative points for a drawing.
     * @param {object} drawing Drawing.
     * @returns {{ x: number, y: number }[]}
     */
    static pointsForDrawing(drawing) {
        if (drawing.strokes || drawing.areas) {
            return [
                ...(drawing.strokes || []),
                ...(drawing.areas || []).map(([outline]) => outline)
            ].flat()
        }
        if (drawing.type === 'polygon') return drawing.points
        if (drawing.type === 'zone') {
            return Array.isArray(drawing.contours)
                ? drawing.contours.flat()
                : drawing.points
        }
        if (drawing.type === 'line') return [drawing.start, drawing.end]
        if (drawing.type === 'segment') return [drawing.start, drawing.end]
        if (drawing.type === 'dimension') return drawing.points
        if (drawing.type === 'curve') return drawing.points
        if (drawing.type === 'rect') return [drawing.start, drawing.end]
        if (drawing.type === 'arc') {
            return [drawing.start, drawing.mid, drawing.end]
        }
        if (drawing.type === 'via') {
            const radius = drawing.size / 2
            return [
                { x: drawing.x - radius, y: drawing.y - radius },
                { x: drawing.x + radius, y: drawing.y + radius }
            ]
        }
        if (drawing.type === 'circle') {
            return [
                {
                    x: drawing.center.x - drawing.radius,
                    y: drawing.center.y - drawing.radius
                },
                {
                    x: drawing.center.x + drawing.radius,
                    y: drawing.center.y + drawing.radius
                }
            ]
        }
        if (drawing.type === 'barcode' || drawing.type === 'image') {
            return rectangleBounds(
                drawing.x,
                drawing.y,
                drawing.width,
                drawing.height
            )
        }
        if (drawing.type === 'target' || drawing.type === 'point') {
            const radius = drawing.size / 2
            return [
                { x: drawing.x - radius, y: drawing.y - radius },
                { x: drawing.x + radius, y: drawing.y + radius }
            ]
        }
        return []
    }
}

/**
 * Parses one visible item into drawing and text buckets.
 * @param {Array} node Item node.
 * @param {number} index Item index.
 * @param {object} context Parser context.
 * @returns {{ drawings: object[], texts: object[] }}
 */
function parseVisibleItem(node, index, context) {
    const type = String(node?.[0] || '')
    if (graphicNodeNames.has(type)) {
        return {
            drawings: KicadPcbShapeStyle.layers(node).flatMap((layer, place) =>
                parseGraphicShape(node, index, context, layer, place)
            ),
            texts: []
        }
    }
    if (textBoxNodeNames.has(type)) return parseTextBox(node, index, context)
    if (type === 'table') return parseTable(node, index, context)
    if (type === 'dimension') {
        return parseDimension(node, index, onBoard(context))
    }
    if (type === 'image')
        return {
            drawings: [KicadPcbAnnotationParser.image(node, index, context)],
            texts: []
        }
    if (type === 'barcode') {
        return {
            drawings: [
                KicadPcbAnnotationParser.barcode(node, index, onBoard(context))
            ],
            texts: []
        }
    }
    if (type === 'target')
        return {
            drawings: [KicadPcbAnnotationParser.target(node, index, context)],
            texts: []
        }
    if (type === 'point')
        return {
            drawings: [KicadPcbAnnotationParser.point(node, index, context)],
            texts: []
        }

    return { drawings: [], texts: [] }
}

/**
 * Parses one graphical shape on one of its layers.
 * @param {Array} node Shape node.
 * @param {number} index Shape index.
 * @param {object} context Parser context.
 * @param {string} layer Layer name.
 * @param {number} place Position of the layer in the shape.
 * @returns {object[]}
 */
function parseGraphicShape(node, index, context, layer, place) {
    const side = KicadLayerResolver.sideFromLayer(layer) || context.fallbackSide
    const fill = KicadPcbShapeStyle.isFilled(node, layer)
    const strokeWidth =
        KicadPcbShapeStyle.strokeWidth(node, fill ? 0 : 0.12) *
        KicadFootprintTransform.linearScale(context.transform)
    const strokeStyle = KicadPcbShapeStyle.gapStyle(node)
    const id =
        `${context.ownerId}:drawing:${index}` + (place ? ':' + layer : '')
    const base = {
        id,
        ownerId: context.ownerId,
        sourceType: String(node[0] || ''),
        layer,
        side,
        material: materialForLayer(layer),
        strokeWidth,
        ...(strokeStyle ? { strokeStyle } : {}),
        ...(KicadPcbShapeStyle.hasMaskOpening(
            KicadPcbShapeStyle.layers(node),
            layer
        )
            ? { hasMaskOpening: true }
            : {}),
        ...KicadPcbShapeStyle.maskMargin(node, layer),
        ...(place && layer.endsWith('.Mask') ? { isMaskOpening: true } : {}),
        fill,
        ...(context.netResolver?.resolveNode(child(node, 'net')) || {})
    }

    if (
        node[0] === 'gr_line' ||
        node[0] === 'fp_line' ||
        node[0] === 'gr_vector'
    ) {
        return [
            {
                ...base,
                type: 'line',
                start: point(node, 'start', context),
                end: point(node, 'end', context)
            }
        ]
    }
    if (
        node[0] === 'gr_rect' ||
        node[0] === 'gr_bbox' ||
        node[0] === 'fp_rect'
    ) {
        const sides = strokeStyle
            ? KicadRectangle.sides(node, context.transform)
            : []
        return [
            {
                ...base,
                type: 'polygon',
                points: KicadRectangle.points(node, context.transform),
                // A dashed line needs the round corners in one piece.
                ...(sides.length ? { sides } : {})
            }
        ]
    }
    if (
        context.transform.scaleX !== context.transform.scaleY &&
        (node[0] === 'fp_circle' || node[0] === 'fp_arc')
    ) {
        const shape =
            node[0] === 'fp_circle'
                ? {
                      center: point(node, 'center', boardContext()),
                      end: point(node, 'end', boardContext())
                  }
                : arcPoints(node, boardContext())
        return KicadFootprintTransform.stretchedArc(
            shape,
            context.transform
        ).map((piece, i) => ({ ...base, ...piece, id: i ? id + ':' + i : id }))
    }
    if (node[0] === 'gr_circle' || node[0] === 'fp_circle') {
        const center = point(node, 'center', context)
        const end = point(node, 'end', context)
        return [
            {
                ...base,
                type: 'circle',
                center,
                radius: Geometry.distance(center, end),
                // The gaps of a dashed circle start here.
                ...(strokeStyle
                    ? {
                          startAngle: Math.atan2(
                              end.y - center.y,
                              end.x - center.x
                          )
                      }
                    : {})
            }
        ]
    }
    if (node[0] === 'gr_arc' || node[0] === 'fp_arc') {
        return [{ ...base, type: 'arc', ...arcPoints(node, context) }]
    }
    if (node[0] === 'gr_curve' || node[0] === 'fp_curve') {
        return [
            {
                ...base,
                type: 'curve',
                points: KicadPcbPointListParser.parsePoints(
                    child(node, 'pts'),
                    context.transform
                )
            }
        ]
    }
    if (node[0] === 'gr_poly' || node[0] === 'fp_poly') {
        return [
            {
                ...base,
                type: 'polygon',
                points: KicadPcbPointListParser.parsePoints(
                    child(node, 'pts'),
                    context.transform
                )
            }
        ]
    }

    return []
}

/**
 * Parses one routed copper track segment.
 * @param {Array} node Segment node.
 * @param {number} index Segment index.
 * @param {object} netResolver Net resolver.
 * @returns {object}
 */
function parseSegment(node, index, netResolver) {
    const place = KicadPcbShapeStyle.track(node)
    return {
        id: `board:segment:${index}`,
        ownerId: 'board',
        sourceType: 'segment',
        type: 'segment',
        material: 'copper',
        ...place,
        side: KicadLayerResolver.sideFromLayer(place.layer),
        ...netResolver.resolveNode(child(node, 'net')),
        strokeWidth: numberValue(child(node, 'width')?.[1], 0.2),
        fill: false,
        start: point(node, 'start', boardContext()),
        end: point(node, 'end', boardContext())
    }
}

/**
 * Parses one routed copper arc.
 * @param {Array} node Arc node.
 * @param {number} index Arc index.
 * @param {object} netResolver Net resolver.
 * @returns {object | null}
 */
function parseCopperArc(node, index, netResolver) {
    const place = KicadPcbShapeStyle.track(node)
    if (!isCopperLayer(place.layer)) return null

    return {
        id: `board:arc:${index}`,
        ownerId: 'board',
        sourceType: 'arc',
        type: 'arc',
        material: 'copper',
        ...place,
        side: KicadLayerResolver.sideFromLayer(place.layer),
        ...netResolver.resolveNode(child(node, 'net')),
        strokeWidth: numberValue(child(node, 'width')?.[1], 0.2),
        fill: false,
        start: point(node, 'start', boardContext()),
        mid: point(node, 'mid', boardContext()),
        end: point(node, 'end', boardContext())
    }
}

/**
 * Parses one routed via.
 * @param {Array} node Via node.
 * @param {number} index Via index.
 * @param {object} netResolver Net resolver.
 * @returns {object}
 */
function parseVia(node, index, netResolver) {
    const at = parseAt(child(node, 'at'))
    const layers = (child(node, 'layers') || []).slice(1).map(String)
    const size = numberValue(child(node, 'size')?.[1], 0.6)
    return {
        id: `board:via:${index}`,
        ownerId: 'board',
        sourceType: 'via',
        type: 'via',
        material: 'copper',
        layer: layers.join(','),
        side: KicadLayerResolver.sideFromLayers(layers),
        ...netResolver.resolveNode(child(node, 'net')),
        x: at.x,
        y: at.y,
        size,
        drill: parseDrill(child(node, 'drill')),
        strokeWidth: 0.08,
        fill: true
    }
}

/**
 * Parses a text box as a text item plus optional border drawing.
 * @param {Array} node Text box node.
 * @param {number} index Text box index.
 * @param {object} context Parser context.
 * @returns {{ drawings: object[], texts: object[] }}
 */
function parseTextBox(node, index, context) {
    const sourceType = String(node[0] || '')
    const layer = textValue(child(node, 'layer')) || ''
    const side = KicadLayerResolver.sideFromLayer(layer) || context.fallbackSide
    const points = textBoxPoints(node, context)
    const border = booleanValue(child(node, 'border')?.[1], true)
    const strokeStyle = KicadPcbShapeStyle.gapStyle(node)
    const text = parseFramedText(node, {
        id: `${context.ownerId}:text-box:${index}`,
        ownerId: context.ownerId,
        value: String(node[1] || ''),
        layer,
        side,
        // Text boxes state the angle within their part.
        transform: context.transform,
        partRotation: context.transform.rotation,
        sourceType,
        points,
        border
    })
    const drawings = border
        ? [
              {
                  id: `${context.ownerId}:text-box-border:${index}`,
                  ownerId: context.ownerId,
                  sourceType: String(node[0] || ''),
                  type: 'polygon',
                  layer,
                  side,
                  material: materialForLayer(layer),
                  strokeWidth:
                      KicadPcbShapeStyle.strokeWidth(node, 0.1) *
                      KicadFootprintTransform.linearScale(context.transform),
                  ...(strokeStyle ? { strokeStyle } : {}),
                  fill: false,
                  points
              }
          ]
        : []

    return { drawings, texts: [text] }
}

/**
 * Parses a PCB table into cell texts and borders.
 * @param {Array} node Table node.
 * @param {number} index Table index.
 * @param {object} context Parser context.
 * @returns {{ drawings: object[], texts: object[] }}
 */
function parseTable(node, index, context) {
    const tableLayer = textValue(child(node, 'layer')) || ''
    const cells = children(child(node, 'cells'), 'table_cell')
    const parsedCells = cells.map((cellNode, cellIndex) => {
        const layer = textValue(child(cellNode, 'layer')) || tableLayer
        const side =
            KicadLayerResolver.sideFromLayer(layer) || context.fallbackSide
        const points = textBoxPoints(cellNode, context)
        return {
            drawing: {
                id: `${context.ownerId}:table:${index}:${cellIndex}`,
                ownerId: context.ownerId,
                sourceType: 'table',
                type: 'polygon',
                layer,
                side,
                material: materialForLayer(layer),
                strokeWidth: KicadPcbShapeStyle.strokeWidth(cellNode, 0.1),
                fill: false,
                points
            },
            text: parseFramedText(cellNode, {
                id: `${context.ownerId}:table-text:${index}:${cellIndex}`,
                ownerId: context.ownerId,
                value: String(cellNode[1] || ''),
                layer,
                side,
                transform: context.transform,
                partRotation: context.transform.rotation,
                points,
                border: true
            })
        }
    })

    return {
        drawings: parsedCells.map((cell) => cell.drawing),
        texts: parsedCells.map((cell) => cell.text)
    }
}

/**
 * Parses a visible dimension item.
 * @param {Array} node Dimension node.
 * @param {number} index Dimension index.
 * @param {object} context Parser context.
 * @returns {{ drawings: object[], texts: object[] }}
 */
function parseDimension(node, index, context) {
    const layer = textValue(child(node, 'layer')) || ''
    const side = KicadLayerResolver.sideFromLayer(layer) || context.fallbackSide
    const textNode = child(node, 'gr_text')
    const at = parseAt(child(textNode, 'at'))
    const isInFootprint = context.isInFootprint === true
    const isKept = KicadPcbUprightText.isKeptInDimension(node, isInFootprint)
    const rotation = isKept
        ? KicadPcbUprightText.rotation(at.rotation)
        : at.rotation
    const texts = textNode
        ? [
              parseTextLikeNode(textNode, {
                  id: `${context.ownerId}:dimension-text:${index}`,
                  ownerId: context.ownerId,
                  value: String(textNode[1] || ''),
                  position: {
                      ...transformLocalPoint(at, context.transform),
                      rotation
                  },
                  layer: textValue(child(textNode, 'layer')) || layer,
                  side,
                  isUnlocked: isInFootprint && !isKept
              })
          ]
        : []

    const drawing = KicadPcbAnnotationParser.dimension(
        node,
        index,
        context,
        texts[0]
    )
    return { drawings: drawing ? [drawing] : [], texts }
}

/**
 * Parses a group metadata item.
 * @param {Array} node Group node.
 * @param {number} index Group index.
 * @param {string} ownerId Owner id.
 * @returns {object}
 */
function parseGroup(node, index, ownerId) {
    return {
        id: textValue(child(node, 'uuid')) || `${ownerId}:group:${index}`,
        ownerId,
        name: typeof node[1] === 'string' ? node[1] : '',
        members: (child(node, 'members') || []).slice(1).map(String)
    }
}

/**
 * Parses a generated item metadata entry.
 * @param {Array} node Generated node.
 * @param {number} index Generated item index.
 * @param {string} ownerId Owner id.
 * @returns {object}
 */
function parseGeneratedItem(node, index, ownerId) {
    return {
        id: textValue(child(node, 'uuid')) || `${ownerId}:generated:${index}`,
        ownerId,
        type: textValue(child(node, 'type')),
        members: (child(node, 'members') || []).slice(1).map(String)
    }
}

/**
 * Parses shared text-like fields.
 * @param {Array} node Text-like node.
 * @param {object} context Text context.
 * @returns {object}
 */
function parseTextLikeNode(node, context) {
    const font = child(child(node, 'effects'), 'font')
    const justify = parseJustify(node)
    return {
        id: context.id,
        ownerId: context.ownerId,
        propertyName: '',
        value: context.value,
        x: context.position.x,
        y: context.position.y,
        rotation: KicadPcbTextTurn.toModel(
            context.position.rotation ??
                numberValue(child(node, 'angle')?.[1], 0) +
                    (context.partRotation || 0),
            context.layer
        ),
        layer: context.layer,
        side: context.side,
        mirrored: justify.mirrored,
        hAlign: justify.hAlign,
        vAlign: justify.vAlign,
        ...KicadTextFont.onBoard(font, context.transform),
        visible: !hasChild(node, 'hide'),
        excludeFromPositionFiles: false,
        ...(context.isUnlocked ? { isUnlocked: true } : {}),
        ...(context.sourceType ? { sourceType: context.sourceType } : {})
    }
}

/**
 * Parses a text that lies in a frame of its own.
 * @param {Array} node Text box or table cell node.
 * @param {{ points: { x: number, y: number }[], border: boolean, sourceType?: string, partRotation?: number }} context Text context with its frame.
 * @returns {object}
 */
function parseFramedText(node, context) {
    const angle =
        numberValue(child(node, 'angle')?.[1], 0) + (context.partRotation || 0)
    const text = parseTextLikeNode(node, {
        ...context,
        position: { x: 0, y: 0, rotation: angle },
        // KiCad turns these texts with their part, even upside down.
        isUnlocked: context.ownerId !== 'board'
    })
    const strokeWidth =
        KicadPcbShapeStyle.strokeWidth(node, 0) *
        KicadFootprintTransform.linearScale(context.transform)
    const textBox = KicadPcbTextBoxMetadata.build(node, {
        ...context,
        strokeWidth,
        letterHeight: text.sizeY
    })
    const { x, y, lineWidth } = KicadPcbTextBoxLayout.place(
        { points: context.points, margins: textBox.margins, strokeWidth },
        { ...text, angle }
    )

    return { ...text, x, y, textBox: { ...textBox, lineWidth } }
}

/**
 * Parses KiCad text justification.
 * @param {Array | undefined} node Text node.
 * @returns {{ mirrored: boolean, hAlign: string, vAlign: string }}
 */
function parseJustify(node) {
    const values =
        child(child(node, 'effects'), 'justify')?.slice(1).map(String) || []
    return {
        mirrored: values.includes('mirror'),
        hAlign: values.includes('left')
            ? 'left'
            : values.includes('right')
              ? 'right'
              : 'center',
        vAlign: values.includes('top')
            ? 'top'
            : values.includes('bottom')
              ? 'bottom'
              : 'center'
    }
}

/**
 * Builds text box corner points.
 * @param {Array} node Text box node.
 * @param {object} context Parser context.
 * @returns {{ x: number, y: number }[]}
 */
function textBoxPoints(node, context) {
    const polygon = KicadPcbPointListParser.parsePoints(
        child(node, 'pts'),
        context.transform
    )
    return polygon.length > 0
        ? polygon
        : KicadRectangle.corners(node, context.transform)
}

/**
 * Parses one named point node.
 * @param {Array} node Parent node.
 * @param {string} name Point child name.
 * @param {{ transform: object }} context Parser context.
 * @returns {{ x: number, y: number }}
 */
function point(node, name, context) {
    const pointNode = child(node, name) || [name, 0, 0]
    return transformLocalPoint(
        {
            x: numberValue(pointNode[1], 0),
            y: numberValue(pointNode[2], 0)
        },
        context.transform
    )
}

/**
 * Parses the three points of an arc. Files up to KiCad 5 state the center as
 * the start, the first point as the end, and the angle between both ends.
 * @param {Array} node Arc node.
 * @param {{ transform: object }} context Parser context.
 * @returns {{ start: object, mid: object, end: object }}
 */
function arcPoints(node, context) {
    const angle = child(node, 'angle')
    if (child(node, 'mid') || !angle) {
        return {
            start: point(node, 'start', context),
            mid: point(node, 'mid', context),
            end: point(node, 'end', context)
        }
    }
    const center = child(node, 'start') || ['start', 0, 0]
    const first = child(node, 'end') || ['end', 0, 0]
    const x = numberValue(center[1], 0)
    const y = numberValue(center[2], 0)
    const turned = (degrees) =>
        transformLocalPoint(
            Geometry.transformPoint(
                {
                    x: numberValue(first[1], 0) - x,
                    y: numberValue(first[2], 0) - y
                },
                { x, y, rotation: degrees }
            ),
            context.transform
        )
    const sweep = numberValue(angle[1], 0)
    return { start: turned(0), mid: turned(sweep / 2), end: turned(sweep) }
}

/**
 * Builds rectangle bounds around an origin and size.
 * @param {number} x X origin.
 * @param {number} y Y origin.
 * @param {number} width Width.
 * @param {number} height Height.
 * @returns {{ x: number, y: number }[]}
 */
function rectangleBounds(x, y, width, height) {
    return [
        { x, y },
        { x: x + width, y: y + height }
    ]
}

/**
 * Applies a KiCad footprint transform.
 * @param {{ x: number, y: number }} pointValue Point.
 * @param {{ x: number, y: number, rotation: number }} transform Transform.
 * @returns {{ x: number, y: number }}
 */
function transformLocalPoint(pointValue, transform) {
    return Geometry.transformPoint(pointValue, {
        ...transform,
        rotation: -numberValue(transform.rotation, 0)
    })
}

/**
 * Parses an at node.
 * @param {Array | undefined} node At node.
 * @returns {{ x: number, y: number, rotation: number }}
 */
function parseAt(node) {
    return {
        x: numberValue(node?.[1], 0),
        y: numberValue(node?.[2], 0),
        rotation: numberValue(node?.[3], 0)
    }
}

/**
 * Parses a drill node.
 * @param {Array | undefined} node Drill node.
 * @returns {number}
 */
function parseDrill(node) {
    if (!node) return 0
    const direct = node.slice(1).find((value) => typeof value === 'number')
    return numberValue(direct, 0)
}

/**
 * Resolves drawing material from layer.
 * @param {string} layer Layer name.
 * @returns {string}
 */
function materialForLayer(layer) {
    return isCopperLayer(layer) ? 'copper' : 'silk'
}

/**
 * Checks whether a layer is copper.
 * @param {string} layer Layer name.
 * @returns {boolean}
 */
function isCopperLayer(layer) {
    return String(layer || '').endsWith('.Cu')
}

/**
 * Builds a board-space parser context.
 * @returns {{ transform: { x: number, y: number, rotation: number } }}
 */
function boardContext() {
    return { transform: { x: 0, y: 0, rotation: 0 } }
}

/**
 * Changes a context for items that state places of the board in footprints too.
 * @param {object} context Parser context.
 * @returns {object}
 */
function onBoard(context) {
    return { ...context, ...boardContext() }
}

/**
 * Finds direct child nodes, optionally by name.
 * @param {Array | undefined} node Node.
 * @param {string} [name] Child name.
 * @returns {Array[]}
 */
function children(node, name) {
    if (!Array.isArray(node)) return []
    return node.filter((entry) => {
        return Array.isArray(entry) && (!name || entry[0] === name)
    })
}

/**
 * Finds first direct child by name.
 * @param {Array | undefined} node Node.
 * @param {string} name Child name.
 * @returns {Array | undefined}
 */
function child(node, name) {
    return children(node, name)[0]
}

/**
 * Checks whether a child exists.
 * @param {Array | undefined} node Node.
 * @param {string} name Child name.
 * @returns {boolean}
 */
function hasChild(node, name) {
    return Boolean(child(node, name))
}

/**
 * Reads node text value.
 * @param {Array | undefined} node Node.
 * @returns {string}
 */
function textValue(node) {
    return String(node?.[1] || '')
}

/**
 * Reads a number with fallback.
 * @param {unknown} value Raw value.
 * @param {number} fallback Fallback value.
 * @returns {number}
 */
function numberValue(value, fallback) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * Reads a KiCad boolean-like value with fallback.
 * @param {unknown} value Raw value.
 * @param {boolean} fallback Fallback value.
 * @returns {boolean}
 */
function booleanValue(value, fallback) {
    if (value === true || value === 'yes' || value === 1 || value === '1') {
        return true
    }
    if (value === false || value === 'no' || value === 0 || value === '0') {
        return false
    }
    return fallback
}
