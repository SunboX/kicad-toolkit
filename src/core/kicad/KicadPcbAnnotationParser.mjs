// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadStrokeFont } from '../../ui/KicadStrokeFont.mjs'
import { Geometry } from './Geometry.mjs'
import { KicadLayerResolver } from './KicadLayerResolver.mjs'
import { KicadPcbBarcodeGeometry } from './KicadPcbBarcodeGeometry.mjs'
import { KicadPcbDimensionGeometry } from './KicadPcbDimensionGeometry.mjs'
import { KicadPcbPointListParser } from './KicadPcbPointListParser.mjs'
import { KicadPcbShapeStyle } from './KicadPcbShapeStyle.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const { booleanValue, child, numberValue } = SExpressionTree

/** Lines of dimensions in files up to KiCad 5, which state every one of them. */
const DRAWN_LINES = [
    'feature1',
    'feature2',
    'crossbar',
    'arrow1a',
    'arrow1b',
    'arrow2a',
    'arrow2b'
]

const FRAMES = ['none', 'rectangle', 'circle']

/**
 * Parses the items of a board or a footprint that state what they show and not
 * what they draw: dimensions, barcodes, and markers. Their lines follow as
 * `strokes` and their areas as `areas`, each with its outline and its holes.
 */
export class KicadPcbAnnotationParser {
    /**
     * Parses the lines of a dimension.
     * @param {Array} node Dimension node.
     * @param {number} index Dimension index.
     * @param {{ ownerId: string, transform: object, fallbackSide: string }} context Parser context.
     * @param {object | undefined} text Parsed text of the dimension.
     * @returns {object | null} Drawing, or none without a place.
     */
    static dimension(node, index, context, text) {
        const style = child(node, 'style')
        const drawn = DRAWN_LINES.map((name) =>
            KicadPcbAnnotationParser.#points(child(node, name), context)
        ).filter((points) => points.length > 1)
        const stated = KicadPcbAnnotationParser.#points(node, context)
        const points = (
            stated.length ? stated : drawn.map(([start]) => start)
        ).slice(0, 2)
        if (points.length < 2) return null

        const kind = firstText(child(node, 'type')) || 'linear'
        const number = (parent, name, fallback) =>
            numberValue(child(parent, name)?.[1], fallback)
        return {
            ...KicadPcbAnnotationParser.#base(
                'dimension',
                node,
                index,
                context
            ),
            dimensionKind: kind,
            strokeWidth: number(
                style,
                'thickness',
                KicadPcbShapeStyle.strokeWidth(node, 0.12)
            ),
            fill: false,
            points,
            strokes: drawn.length
                ? drawn
                : KicadPcbDimensionGeometry.strokes({
                      kind,
                      points,
                      height: number(node, 'height', 0),
                      isVertical: number(node, 'orientation', 0) === 1,
                      leaderLength: number(node, 'leader_length', 0),
                      arrowLength: number(style, 'arrow_length', 1.27),
                      isInward:
                          firstText(child(style, 'arrow_direction')) ===
                          'inward',
                      extensionHeight: number(style, 'extension_height', 0),
                      extensionOffset: number(style, 'extension_offset', 0),
                      frame: FRAMES[number(style, 'text_frame', 0)] || 'none',
                      text: text
                          ? {
                                x: text.x,
                                y: text.y,
                                rotation: text.mirrored
                                    ? -text.rotation
                                    : text.rotation,
                                width: KicadStrokeFont.measureLine(
                                    text.value,
                                    text.sizeX
                                ),
                                letterWidth: text.sizeX,
                                letterHeight: text.sizeY,
                                thickness: text.thickness
                            }
                          : null
                  })
        }
    }

    /**
     * Parses one reference image as a visible placeholder. KiCad never makes
     * such an image, on any layer.
     * @param {Array} node Image node.
     * @param {number} index Image index.
     * @param {{ ownerId: string, transform: object, fallbackSide: string }} context Parser context.
     * @returns {object}
     */
    static image(node, index, context) {
        const { x, y } = KicadPcbAnnotationParser.#place(node, context)
        const scale = Math.max(numberValue(child(node, 'scale')?.[1], 1), 0.1)
        return {
            ...KicadPcbAnnotationParser.#base('image', node, index, context),
            x,
            y,
            width: scale,
            height: scale,
            data: firstText(child(node, 'data'))
        }
    }

    /**
     * Parses one barcode.
     * @param {Array} node Barcode node.
     * @param {number} index Barcode index.
     * @param {{ ownerId: string, transform: object, fallbackSide: string }} context Parser context.
     * @returns {object}
     */
    static barcode(node, index, context) {
        const base = KicadPcbAnnotationParser.#base(
            'barcode',
            node,
            index,
            context
        )
        const { x, y, rotation } = KicadPcbAnnotationParser.#place(
            node,
            context
        )
        const size = child(node, 'size') || ['size', 1, 1]
        const margins = child(node, 'margins')
        const width = numberValue(size[1], 1)
        const barcode = {
            width,
            height: numberValue(size[2], width),
            text: firstText(child(node, 'text')),
            barcodeType: firstText(child(node, 'type')) || 'qr',
            errorCorrection: firstText(child(node, 'ecc_level')) || 'L',
            showText: !booleanValue(child(node, 'hide')?.[1], false),
            isKnockout: booleanValue(child(node, 'knockout')?.[1], false)
        }
        const { areas, strokes, strokeWidth } = KicadPcbBarcodeGeometry.draw({
            type: barcode.barcodeType,
            text: barcode.text,
            level: barcode.errorCorrection,
            width: barcode.width,
            height: barcode.height,
            showsText: barcode.showText,
            textHeight: numberValue(child(node, 'text_height')?.[1], 1.5),
            isKnockout: barcode.isKnockout,
            margins: [
                numberValue(margins?.[1], 0),
                numberValue(margins?.[2], 0)
            ]
        })
        // A code on the bottom can be read from there.
        const mirror = base.layer.startsWith('B.') ? -1 : 1
        const place = (point) =>
            Geometry.transformPoint(
                { x: point.x * mirror, y: point.y },
                { x, y, rotation: -rotation }
            )
        const placeAll = (lines) => lines.map((line) => line.map(place))
        return {
            ...base,
            x,
            y,
            rotation,
            ...barcode,
            strokeWidth,
            areas: areas.map(placeAll),
            strokes: placeAll(strokes)
        }
    }

    /**
     * Parses one target marker.
     * @param {Array} node Target node.
     * @param {number} index Target index.
     * @param {{ ownerId: string, transform: object, fallbackSide: string }} context Parser context.
     * @returns {object}
     */
    static target(node, index, context) {
        const { x, y } = KicadPcbAnnotationParser.#place(node, context)
        const size = numberValue(child(node, 'size')?.[1], 1)
        const isCross = node.slice(1).map(String).includes('x')
        const half = size / 2
        const lines = isCross
            ? [
                  [-half, -half, half, half],
                  [-half, half, half, -half]
              ]
            : [
                  [-half, 0, half, 0],
                  [0, -half, 0, half]
              ]
        const radius = isCross ? half : size / 3
        const count = 72
        return {
            ...KicadPcbAnnotationParser.#base('target', node, index, context),
            shape: isCross ? 'x' : 'plus',
            x,
            y,
            size,
            strokeWidth: numberValue(child(node, 'width')?.[1], 0.12),
            strokes: [
                Array.from({ length: count + 1 }, (_, step) => {
                    const angle = ((step % count) * 2 * Math.PI) / count
                    return {
                        x: x + radius * Math.cos(angle),
                        y: y + radius * Math.sin(angle)
                    }
                }),
                ...lines.map(([x1, y1, x2, y2]) => [
                    { x: x + x1, y: y + y1 },
                    { x: x + x2, y: y + y2 }
                ])
            ]
        }
    }

    /**
     * Parses one point marker.
     * @param {Array} node Point node.
     * @param {number} index Point index.
     * @param {{ ownerId: string, transform: object, fallbackSide: string }} context Parser context.
     * @returns {object}
     */
    static point(node, index, context) {
        const { x, y } = KicadPcbAnnotationParser.#place(node, context)
        return {
            ...KicadPcbAnnotationParser.#base('point', node, index, context),
            x,
            y,
            size: numberValue(child(node, 'size')?.[1], 0.5)
        }
    }

    /**
     * Builds the fields that all items have.
     * @param {string} type Type.
     * @param {Array} node Node.
     * @param {number} index Item index.
     * @param {{ ownerId: string, fallbackSide: string }} context Parser context.
     * @returns {object}
     */
    static #base(type, node, index, { ownerId, fallbackSide }) {
        const layer = firstText(child(node, 'layer'))
        return {
            id: `${ownerId}:${type}:${index}`,
            ownerId,
            sourceType: type,
            type,
            layer,
            side: KicadLayerResolver.sideFromLayer(layer) || fallbackSide,
            material: layer.endsWith('.Cu') ? 'copper' : 'silk'
        }
    }

    /**
     * Resolves the place of an item on the board.
     * @param {Array} node Node.
     * @param {{ transform: object }} context Parser context.
     * @returns {{ x: number, y: number, rotation: number }}
     */
    static #place(node, { transform }) {
        const at = child(node, 'at')
        const rotation = numberValue(at?.[3], 0)
        return {
            ...Geometry.transformPoint(
                { x: numberValue(at?.[1], 0), y: numberValue(at?.[2], 0) },
                { ...transform, rotation: -numberValue(transform.rotation, 0) }
            ),
            rotation
        }
    }

    /**
     * Parses the points of an item.
     * @param {Array | undefined} node Node with a list of points.
     * @param {{ transform: object }} context Parser context.
     * @returns {{ x: number, y: number }[]}
     */
    static #points(node, { transform }) {
        return KicadPcbPointListParser.parsePoints(
            child(node, 'pts'),
            transform
        )
    }
}

/**
 * Reads the first value of a node as text.
 * @param {Array | undefined} node Node.
 * @returns {string}
 */
function firstText(node) {
    return String(node?.[1] ?? '')
}
