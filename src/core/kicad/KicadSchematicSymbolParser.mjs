// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'
import { KicadHideFlag } from './KicadHideFlag.mjs'
import { KicadRectangle } from './KicadRectangle.mjs'
import { KicadSchematicFill } from './KicadSchematicFill.mjs'
import { KicadSchematicStyleParser } from './KicadSchematicStyleParser.mjs'
import { KicadSchematicSymbolTransform as Transform } from './KicadSchematicSymbolTransform.mjs'
import { KicadSymbolTextParser } from './KicadSymbolTextParser.mjs'
import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'

const defaultInkColor = '#1f2430'
const defaultFillColor = 'none'

/**
 * Parses placed KiCad schematic symbol graphics and pins from library symbols.
 */
export class KicadSchematicSymbolParser {
    /**
     * Parses graphical primitives for one placed symbol.
     * @param {Array | undefined} symbol Library symbol node.
     * @param {string} ownerIndex Symbol owner id.
     * @param {object} transform Placement transform.
     * @param {{ unit: number, convert: number }} selection Unit/body selection.
     * @returns {{ lines: object[], rectangles: object[], ellipses: object[], arcs: object[], polygons: object[], beziers: object[] }}
     */
    static parsePrimitives(symbol, ownerIndex, transform, selection) {
        const primitiveSource = collectSymbolPrimitiveNodes(symbol, selection)
        return {
            lines: primitiveSource.flatMap((node, index) =>
                parseSymbolPolyline(node, index, ownerIndex, transform, false)
            ),
            rectangles: primitiveSource
                .filter((node) => ['rectangle', 'text_box'].includes(node[0]))
                .map((node, index) =>
                    parseSymbolRectangle(node, index, ownerIndex, transform)
                ),
            ellipses: primitiveSource
                .filter((node) => node[0] === 'circle')
                .map((node, index) =>
                    parseSymbolCircle(node, index, ownerIndex, transform)
                ),
            arcs: primitiveSource
                .filter((node) => node[0] === 'arc')
                .map((node, index) =>
                    parseSymbolArc(node, index, ownerIndex, transform)
                ),
            polygons: primitiveSource.flatMap((node, index) =>
                parseSymbolPolyline(node, index, ownerIndex, transform, true)
            ),
            beziers: primitiveSource
                .filter((node) => node[0] === 'bezier')
                .map((node, index) =>
                    parseSymbolBezier(node, index, ownerIndex, transform)
                )
        }
    }

    /**
     * Parses pins for one placed symbol.
     * @param {Array | undefined} symbol Library symbol node.
     * @param {string} ownerIndex Owner id.
     * @param {object} transform Placement transform.
     * @param {{ unit: number, convert: number }} selection Unit/body selection.
     * @returns {object[]}
     */
    static parsePins(symbol, ownerIndex, transform, selection) {
        const hidePinNumbers = KicadHideFlag.pinNumbersHidden(symbol)
        const hidePinNames = KicadHideFlag.pinNamesHidden(symbol)
        const nameOffset = pinNameOffset(symbol)
        return collectSymbolPinNodes(symbol, selection).map((node) => {
            const at = parseAt(child(node, 'at'))
            const electricalType = String(node[1] || '')
            const pinStyle = String(node[2] || 'line')
            const name = textValue(child(node, 'name')) || ''
            const nameFont = parsePinTextFont(child(node, 'name'))
            const numberFont = parsePinTextFont(child(node, 'number'))
            const visible = !KicadHideFlag.isSet(node)
            const connection = Transform.point({ x: at.x, y: at.y }, transform)
            const length = numberValue(child(node, 'length')?.[1], 2.54)
            const innerLocal = pointFromPinConnection(at, length)
            const inner = Transform.point(innerLocal, transform)
            // A pin without length faces somewhere too.
            const orientation = orientationFromBodyAndConnection(
                Transform.point(pointFromPinConnection(at, 1), transform),
                connection
            )
            return {
                x: inner.x,
                y: inner.y,
                length: Geometry.distance(inner, connection),
                name,
                // A made-up number could be the one of another pin.
                designator: textValue(child(node, 'number')) || '',
                nameFontSize: nameFont.size,
                nameOffset,
                nameVisible:
                    visible &&
                    nameFont.visible &&
                    !hidePinNames &&
                    Boolean(name.trim()) &&
                    name.trim() !== '~',
                numberFontSize: numberFont.size,
                numberVisible: visible && numberFont.visible && !hidePinNumbers,
                orientation,
                electrical: 4,
                electricalType,
                pinStyle,
                color: defaultInkColor,
                labelColor: defaultInkColor,
                labelMode: 'number-only',
                endpointVisible: visible && Boolean(transform.endpointVisible),
                visible,
                ownerIndex
            }
        })
    }
}

/**
 * Reads the library symbol pin-name offset.
 * @param {Array | undefined} symbol Library symbol node.
 * @returns {number}
 */
function pinNameOffset(symbol) {
    return numberValue(child(child(symbol, 'pin_names'), 'offset')?.[1], 0.5)
}

/**
 * Parses pin-number font visibility and size.
 * @param {Array | undefined} node Pin number node.
 * @returns {{ size: number, visible: boolean }}
 */
function parsePinTextFont(node) {
    if (!Array.isArray(node)) return { size: 0, visible: false }
    const effects = child(node, 'effects')
    const font = child(effects, 'font')
    const sizeNode = child(font, 'size') || ['size', 1.27, 1.27]
    const width = numberValue(sizeNode[1], 1.27)
    const height = numberValue(sizeNode[2], width)
    const size = Math.max(width, height)
    return { size, visible: size > 0 && !KicadHideFlag.isTextHidden(node) }
}

/**
 * Collects supported primitive nodes from selected symbol units.
 * @param {Array | undefined} symbol Library symbol node.
 * @param {{ unit: number, convert: number }} selection Unit/body selection.
 * @returns {Array[]}
 */
function collectSymbolPrimitiveNodes(symbol, selection) {
    return KicadSymbolUnits.nodes(symbol, selection).filter((node) => {
        if (node[0] === 'text_box') {
            return !KicadSymbolTextParser.textBox(node).hidden
        }
        return ['polyline', 'rectangle', 'circle', 'arc', 'bezier'].includes(
            String(node[0] || '')
        )
    })
}

/**
 * Collects selected pin nodes from a symbol definition.
 * @param {Array | undefined} symbol Library symbol node.
 * @param {{ unit: number, convert: number }} selection Unit/body selection.
 * @returns {Array[]}
 */
function collectSymbolPinNodes(symbol, selection) {
    return KicadSymbolUnits.nodes(symbol, selection).filter((node) => {
        return node[0] === 'pin'
    })
}

/**
 * Parses a symbol polyline as either lines or filled polygon.
 * @param {Array} node Primitive node.
 * @param {number} index Primitive index.
 * @param {string} ownerIndex Owner id.
 * @param {object} transform Transform.
 * @param {boolean} polygonsOnly Whether to return only filled polygons.
 * @returns {object[]}
 */
function parseSymbolPolyline(node, index, ownerIndex, transform, polygonsOnly) {
    if (node[0] !== 'polyline') return []
    const points = parsePoints(child(node, 'pts')).map((point) =>
        Transform.point(point, transform)
    )
    const strokeFields = KicadSchematicStyleParser.strokeFields(node)
    const fillFields = KicadSchematicStyleParser.fillFields(node)
    const fill = fillType(node)
    const isFilled = fill !== 'none'
    const isSolid = KicadSchematicFill.isFilled({ fill })
    if (polygonsOnly) {
        return isFilled
            ? [
                  {
                      points,
                      color: defaultInkColor,
                      fill,
                      ...strokeFields,
                      ...fillFields,
                      isSolid,
                      transparent: !isSolid,
                      lineWidth: strokeWidth(node),
                      ownerIndex,
                      renderOrder: index
                  }
              ]
            : []
    }
    if (isFilled) return []
    return points.slice(0, -1).map((point, pointIndex) => ({
        x1: point.x,
        y1: point.y,
        x2: points[pointIndex + 1].x,
        y2: points[pointIndex + 1].y,
        color: defaultInkColor,
        width: strokeWidth(node),
        ...strokeFields,
        ownerIndex,
        renderOrder: index * 100 + pointIndex
    }))
}

/**
 * Parses a symbol rectangle or the frame of a text box.
 * @param {Array} node Rectangle or text box node.
 * @param {number} index Rectangle index.
 * @param {string} ownerIndex Owner id.
 * @param {object} transform Transform.
 * @returns {object}
 */
function parseSymbolRectangle(node, index, ownerIndex, transform) {
    const corners =
        node[0] === 'text_box'
            ? KicadSymbolTextParser.textBox(node)
            : {
                  start: localPoint(child(node, 'start')),
                  end: localPoint(child(node, 'end'))
              }
    const radius = node[0] === 'rectangle' ? KicadRectangle.radius(node) : 0
    return {
        ...Transform.frame(corners, transform),
        ...(radius ? { radius } : {}),
        color: defaultInkColor,
        fill: fillType(node),
        ...KicadSchematicStyleParser.strokeFields(node),
        ...KicadSchematicStyleParser.fillFields(node),
        isSolid: false,
        transparent: true,
        lineWidth: strokeWidth(node),
        ownerIndex,
        sourceType: node[0],
        renderOrder: index
    }
}

/**
 * Parses a symbol circle.
 * @param {Array} node Circle node.
 * @param {number} index Circle index.
 * @param {string} ownerIndex Owner id.
 * @param {object} transform Transform.
 * @returns {object}
 */
function parseSymbolCircle(node, index, ownerIndex, transform) {
    const center = Transform.point(localPoint(child(node, 'center')), transform)
    const radius = numberValue(child(node, 'radius')?.[1], 1)
    return {
        x: center.x,
        y: center.y,
        radiusX: radius,
        radiusY: radius,
        color: defaultInkColor,
        fill: fillType(node),
        ...KicadSchematicStyleParser.strokeFields(node),
        ...KicadSchematicStyleParser.fillFields(node),
        isSolid: false,
        transparent: true,
        lineWidth: strokeWidth(node),
        ownerIndex,
        sourceType: 'circle',
        renderOrder: index
    }
}

/**
 * Parses a symbol arc.
 * @param {Array} node Arc node.
 * @param {number} index Arc index.
 * @param {string} ownerIndex Owner id.
 * @param {object} transform Transform.
 * @returns {object}
 */
function parseSymbolArc(node, index, ownerIndex, transform) {
    return {
        type: 'arc',
        sourceType: 'arc',
        start: Transform.point(localPoint(child(node, 'start')), transform),
        mid: Transform.point(localPoint(child(node, 'mid')), transform),
        end: Transform.point(localPoint(child(node, 'end')), transform),
        color: defaultInkColor,
        width: strokeWidth(node),
        fill: fillType(node),
        ...KicadSchematicStyleParser.strokeFields(node),
        ...KicadSchematicStyleParser.fillFields(node),
        ownerIndex,
        renderOrder: index
    }
}

/**
 * Parses a symbol Bezier.
 * @param {Array} node Bezier node.
 * @param {number} index Bezier index.
 * @param {string} ownerIndex Owner id.
 * @param {object} transform Transform.
 * @returns {object}
 */
function parseSymbolBezier(node, index, ownerIndex, transform) {
    return {
        type: 'bezier',
        sourceType: 'bezier',
        points: parsePoints(child(node, 'pts')).map((point) =>
            Transform.point(point, transform)
        ),
        color: defaultInkColor,
        width: strokeWidth(node),
        fill: fillType(node),
        ...KicadSchematicStyleParser.strokeFields(node),
        ...KicadSchematicStyleParser.fillFields(node),
        ownerIndex,
        renderOrder: index
    }
}

/**
 * Resolves the body-side pin point from a KiCad connection point.
 * @param {{ x: number, y: number, rotation: number }} at Pin at.
 * @param {number} length Pin length.
 * @returns {{ x: number, y: number }}
 */
function pointFromPinConnection(at, length) {
    const radians = (Number(at.rotation) || 0) * (Math.PI / 180)
    return {
        x: at.x + Math.cos(radians) * length,
        y: at.y + Math.sin(radians) * length
    }
}

/**
 * Resolves Altium-style pin orientation.
 * @param {{ x: number, y: number }} body Body-side point.
 * @param {{ x: number, y: number }} connection Connection point.
 * @returns {'left' | 'right' | 'top' | 'bottom'}
 */
function orientationFromBodyAndConnection(body, connection) {
    const dx = connection.x - body.x
    const dy = connection.y - body.y
    if (Math.abs(dx) >= Math.abs(dy)) {
        return dx < 0 ? 'left' : 'right'
    }
    return dy < 0 ? 'top' : 'bottom'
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
 * Parses point list.
 * @param {Array | undefined} node Points node.
 * @returns {{ x: number, y: number }[]}
 */
function parsePoints(node) {
    return children(node, 'xy').map((entry) => ({
        x: numberValue(entry[1], 0),
        y: numberValue(entry[2], 0)
    }))
}

/**
 * Parses local point node.
 * @param {Array | undefined} node Point node.
 * @returns {{ x: number, y: number }}
 */
function localPoint(node) {
    return {
        x: numberValue(node?.[1], 0),
        y: numberValue(node?.[2], 0)
    }
}

/**
 * Parses a primitive stroke width.
 * @param {Array} node Primitive node.
 * @returns {number}
 */
function strokeWidth(node) {
    return KicadSchematicStyleParser.strokeWidth(node, 0.15)
}

/**
 * Parses a primitive fill type.
 * @param {Array} node Primitive node.
 * @returns {string}
 */
function fillType(node) {
    return KicadSchematicStyleParser.fillType(node, defaultFillColor)
}

/**
 * Finds direct child nodes.
 * @param {Array | undefined} node Parent node.
 * @param {string} [name] Optional child name.
 * @returns {Array[]}
 */
function children(node, name) {
    if (!Array.isArray(node)) return []
    return node.filter((entry) => {
        return Array.isArray(entry) && (!name || entry[0] === name)
    })
}

/**
 * Finds the first named direct child.
 * @param {Array | undefined} node Parent node.
 * @param {string} name Child name.
 * @returns {Array | undefined}
 */
function child(node, name) {
    return children(node, name)[0]
}

/**
 * Reads text value from a simple node.
 * @param {Array | undefined} node Node.
 * @returns {string}
 */
function textValue(node) {
    return String(node?.[1] || '')
}

/**
 * Reads a number with fallback.
 * @param {unknown} value Value.
 * @param {number} fallback Fallback.
 * @returns {number}
 */
function numberValue(value, fallback) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
}
