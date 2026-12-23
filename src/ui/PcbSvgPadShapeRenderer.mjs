// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { pathFromPoints } from './PcbSvgPathBuilder.mjs'
import { KicadArcGeometry } from '../core/kicad/KicadArcGeometry.mjs'
import { KicadPcbPadCopper } from '../core/kicad/KicadPcbPadCopper.mjs'

/**
 * Renders pad copper and drill shapes.
 */
export class PcbSvgPadShapeRenderer {
    /**
     * Renders the copper of a pad by its shape.
     * @param {object} source Pad model.
     * @param {string} attributes SVG attributes.
     * @returns {string}
     */
    static renderPadShape(source, attributes) {
        const {
            x: centerX,
            y: centerY,
            rotation
        } = KicadPcbPadCopper.place(source)
        const pad = { ...source, x: centerX, y: centerY }
        const transform = `transform="rotate(${formatNumber(rotation)} ${formatNumber(pad.x)} ${formatNumber(pad.y)})"`
        if (KicadPcbPadCopper.hasOwnShapes(pad)) {
            return renderCustomPad(pad, attributes)
        }

        if (pad.shape === 'circle') {
            return `<circle ${attributes} cx="${formatNumber(pad.x)}" cy="${formatNumber(pad.y)}" r="${formatNumber(Math.max(pad.width, pad.height) / 2)}"/>`
        }

        const polygon = polygonPadPoints(pad)
        if (polygon.length > 0) {
            return `<path ${attributes} ${transform} d="${pathFromPoints(polygon, true)}"/>`
        }

        const x = pad.x - pad.width / 2
        const y = pad.y - pad.height / 2
        const radiusAttributes = padRadiusAttributes(pad)

        return `<rect ${attributes} ${transform} x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(pad.width)}" height="${formatNumber(pad.height)}"${radiusAttributes}/>`
    }

    /**
     * Renders circular and oval pad drill geometry.
     * @param {object} pad Pad model.
     * @param {string} attributes SVG attributes.
     * @returns {string}
     */
    static renderPadDrillShape(pad, attributes) {
        const width = Number(pad.drillWidth || pad.drill || 0)
        const height = Number(pad.drillHeight || pad.drill || width)
        // The hole marks the place of the pad, its copper can lie beside it.
        const center = { x: Number(pad.x || 0), y: Number(pad.y || 0) }
        const isOval = pad.drillShape === 'oval' && width > 0 && height > 0
        if (!isOval || Math.abs(width - height) < Number.EPSILON) {
            return `<circle ${attributes} cx="${formatNumber(center.x)}" cy="${formatNumber(center.y)}" r="${formatNumber(width / 2)}"/>`
        }
        const radius = Math.min(width, height) / 2
        const x = center.x - width / 2
        const y = center.y - height / 2
        const transform = `rotate(${formatNumber(pad.shapeRotation ?? pad.rotation ?? 0)} ${formatNumber(center.x)} ${formatNumber(center.y)})`
        return `<rect ${attributes} transform="${transform}" x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(width)}" height="${formatNumber(height)}" rx="${formatNumber(radius)}" ry="${formatNumber(radius)}"/>`
    }
}

/**
 * Renders a custom pad from its anchor and its local primitive geometry.
 * @param {object} pad Pad model.
 * @param {string} attributes SVG attributes.
 * @returns {string}
 */
function renderCustomPad(pad, attributes) {
    const shapes = KicadPcbPadCopper.shapes(pad)
    const customAttributes = strokedPadAttributes(
        attributes.replace(
            'class="pcb-pad"',
            'class="pcb-pad pcb-pad--custom"'
        ),
        shapes
    )
    const transform = `translate(${formatNumber(pad.x)} ${formatNumber(pad.y)}) rotate(${formatNumber(pad.shapeRotation ?? pad.rotation ?? 0)})`
    const border = borderScaling(attributes)
    return `<g ${customAttributes} transform="${transform}">${renderCustomAnchor(pad, border)}${shapes.map((shape) => renderCustomPrimitive(shape, border)).join('')}</g>`
}

/**
 * Reads how the border of a pad scales. Shapes do not inherit this property
 * from their group, so each shape with the border of the pad has to state it.
 * Otherwise the border grows with the board and widens the copper.
 * @param {string} attributes SVG attributes of the pad.
 * @returns {string}
 */
function borderScaling(attributes) {
    return /\svector-effect="[^"]*"/u.exec(attributes)?.[0] || ''
}

/**
 * Gives lines that are copper the color of the pad instead of the color of its
 * border, and the round ends that KiCad gives them. Both stand on the pad, so
 * that style sheets still color all of it at once.
 * @param {string} attributes SVG attributes of the pad.
 * @param {object[]} shapes Shapes of the pad.
 * @returns {string}
 */
function strokedPadAttributes(attributes, shapes) {
    if (!shapes.some((shape) => Number(shape.strokeWidth) > 0)) {
        return attributes
    }
    const fill = /(?:^|\s)fill="([^"]*)"/u.exec(attributes)?.[1]
    const colored = fill
        ? attributes.replace(/(^|\s)stroke="[^"]*"/u, `$1stroke="${fill}"`)
        : attributes
    return `${colored} stroke-linecap="round" stroke-linejoin="round"`
}

/**
 * Renders the anchor, the piece of copper that every custom pad has, below the
 * other shapes. An anchor that an area covers is left out, since colors that
 * let light through would show both.
 * @param {object} pad Pad model.
 * @param {string} border Attribute of the border of the pad.
 * @returns {string}
 */
function renderCustomAnchor(pad, border) {
    const anchor = KicadPcbPadCopper.anchor(pad)
    if (!anchor || KicadPcbPadCopper.coversAnchor(pad)) return ''
    const className = 'pcb-pad-primitive pcb-pad-primitive--anchor'
    return anchor.isRound
        ? `<circle class="${className}" cx="0" cy="0" r="${formatNumber(anchor.width / 2)}"${border}/>`
        : `<rect class="${className}" x="${formatNumber(-anchor.width / 2)}" y="${formatNumber(-anchor.height / 2)}" width="${formatNumber(anchor.width)}" height="${formatNumber(anchor.height)}"${border}/>`
}

/**
 * Renders one custom pad primitive.
 * @param {object} primitive Primitive model.
 * @param {string} border Attribute of the border of the pad.
 * @returns {string}
 */
function renderCustomPrimitive(primitive, border) {
    const className = `pcb-pad-primitive pcb-pad-primitive--${primitive.type || 'polygon'}`
    const fill = primitive.fill === false ? ' fill="none"' : ''
    const strokeWidth = primitiveStrokeWidthAttribute(primitive) || border
    if (primitive.type === 'line') {
        return `<line class="${className}" x1="${formatNumber(primitive.start?.x)}" y1="${formatNumber(primitive.start?.y)}" x2="${formatNumber(primitive.end?.x)}" y2="${formatNumber(primitive.end?.y)}"${fill}${strokeWidth}/>`
    }
    if (primitive.type === 'circle') {
        const radius = distance(primitive.center, primitive.end)
        return `<circle class="${className}" cx="${formatNumber(primitive.center?.x)}" cy="${formatNumber(primitive.center?.y)}" r="${formatNumber(radius)}"${fill}${strokeWidth}/>`
    }
    if (primitive.type === 'arc') {
        return `<path class="${className}" d="${arcPath(primitive)}"${fill}${strokeWidth}/>`
    }
    if (primitive.type === 'curve') {
        return `<path class="${className}" d="${curvePath(primitive.points || [])}"${fill}${strokeWidth}/>`
    }
    return `<path class="${className}" d="${pathFromPoints(primitive.points || [], true)}"${fill}${strokeWidth}/>`
}

/**
 * Renders an optional primitive stroke-width override.
 * @param {object} primitive Primitive model.
 * @returns {string}
 */
function primitiveStrokeWidthAttribute(primitive) {
    const strokeWidth = Number(primitive.strokeWidth || 0)
    return strokeWidth > 0 ? ` stroke-width="${formatNumber(strokeWidth)}"` : ''
}

/**
 * Converts a three-point primitive arc to SVG arc syntax.
 * @param {{ start?: object, mid?: object, end?: object }} primitive Arc primitive.
 * @returns {string}
 */
function arcPath(primitive) {
    const start = primitive.start
    const mid = primitive.mid
    const end = primitive.end
    if (!start || !mid || !end) return ''

    const arc = KicadArcGeometry.fromThreePoints(start, mid, end)
    const startPath = `M ${formatNumber(start.x)} ${formatNumber(start.y)}`
    if (!arc) {
        return `${startPath} Q ${formatNumber(mid.x)} ${formatNumber(mid.y)} ${formatNumber(end.x)} ${formatNumber(end.y)}`
    }

    return [
        startPath,
        'A',
        formatNumber(arc.radius),
        formatNumber(arc.radius),
        '0',
        arc.largeArc ? '1' : '0',
        arc.sweep ? '1' : '0',
        formatNumber(end.x),
        formatNumber(end.y)
    ].join(' ')
}

/**
 * Converts custom pad curve points to SVG cubic path syntax.
 * @param {object[]} points Curve points.
 * @returns {string}
 */
function curvePath(points) {
    const [start] = points
    if (points.length < 4 || !start) {
        return pathFromPoints(points, false)
    }

    const commands = ['M', formatNumber(start.x), formatNumber(start.y)]
    let index = 1
    while (index + 2 < points.length) {
        const firstControl = points[index]
        const secondControl = points[index + 1]
        const end = points[index + 2]
        commands.push(
            'C',
            formatNumber(firstControl.x),
            formatNumber(firstControl.y),
            formatNumber(secondControl.x),
            formatNumber(secondControl.y),
            formatNumber(end.x),
            formatNumber(end.y)
        )
        index += 3
    }
    for (; index < points.length; index += 1) {
        commands.push(
            'L',
            formatNumber(points[index].x),
            formatNumber(points[index].y)
        )
    }
    return commands.join(' ')
}

/**
 * Builds explicit polygon points for pad shapes that cannot be rectangles.
 * @param {object} pad Pad model.
 * @returns {{ x: number, y: number }[]}
 */
function polygonPadPoints(pad) {
    if (pad.shape === 'trapezoid') {
        return KicadPcbPadCopper.trapezoid(pad).map((point) => ({
            x: pad.x + point.x,
            y: pad.y + point.y
        }))
    }
    if (pad.chamferRatio && pad.chamfers?.length) {
        return chamferedRectanglePoints(pad)
    }
    return []
}

/**
 * Builds chamfered rectangle pad points.
 * @param {object} pad Pad model.
 * @returns {{ x: number, y: number }[]}
 */
function chamferedRectanglePoints(pad) {
    const left = pad.x - pad.width / 2
    const right = pad.x + pad.width / 2
    const top = pad.y - pad.height / 2
    const bottom = pad.y + pad.height / 2
    const chamfer = Math.min(
        Math.min(pad.width, pad.height) * Number(pad.chamferRatio || 0),
        pad.width / 2,
        pad.height / 2
    )
    const corners = new Set((pad.chamfers || []).map(String))
    const points = []

    points.push(
        corners.has('top_left')
            ? { x: left + chamfer, y: top }
            : { x: left, y: top }
    )
    if (corners.has('top_right')) points.push({ x: right - chamfer, y: top })
    points.push(
        corners.has('top_right')
            ? { x: right, y: top + chamfer }
            : { x: right, y: top }
    )
    if (corners.has('bottom_right')) {
        points.push({ x: right, y: bottom - chamfer })
        points.push({ x: right - chamfer, y: bottom })
    } else {
        points.push({ x: right, y: bottom })
    }
    if (corners.has('bottom_left'))
        points.push({ x: left + chamfer, y: bottom })
    points.push(
        corners.has('bottom_left')
            ? { x: left, y: bottom - chamfer }
            : { x: left, y: bottom }
    )
    if (corners.has('top_left')) points.push({ x: left, y: top + chamfer })

    return points
}

/**
 * Renders SVG corner radius attributes for rounded pad shapes.
 * @param {object} pad Pad model.
 * @returns {string}
 */
function padRadiusAttributes(pad) {
    if (pad.shape === 'oval') {
        const radius = Math.min(pad.width, pad.height) / 2
        return ` rx="${formatNumber(radius)}" ry="${formatNumber(radius)}"`
    }

    if (pad.shape === 'roundrect') {
        return ` rx="${formatNumber(pad.width * pad.roundrectRatio)}" ry="${formatNumber(pad.height * pad.roundrectRatio)}"`
    }

    return ''
}

/**
 * Measures distance between two points.
 * @param {object | undefined} first First point.
 * @param {object | undefined} second Second point.
 * @returns {number}
 */
function distance(first, second) {
    const dx = Number(first?.x || 0) - Number(second?.x || 0)
    const dy = Number(first?.y || 0) - Number(second?.y || 0)
    return Math.hypot(dx, dy)
}

/**
 * Formats a number for compact SVG output.
 * @param {number} value Number.
 * @returns {string}
 */
function formatNumber(value) {
    return Number(value || 0)
        .toFixed(4)
        .replace(/\.?0+$/u, '')
}
