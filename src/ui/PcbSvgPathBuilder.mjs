// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadArcGeometry } from '../core/kicad/KicadArcGeometry.mjs'
import { SvgTextFormat } from './SvgTextFormat.mjs'

/**
 * Converts points to an SVG path.
 * @param {{ x: number, y: number }[]} points Points to render.
 * @param {boolean} close Whether to close the path.
 * @returns {string}
 */
export function pathFromPoints(points, close) {
    if (!Array.isArray(points) || !points.length) return ''
    const [first, ...rest] = points
    const commands = [`M ${formatNumber(first.x)} ${formatNumber(first.y)}`]
    rest.forEach((point) => {
        commands.push(`L ${formatNumber(point.x)} ${formatNumber(point.y)}`)
    })
    if (close) commands.push('Z')
    return commands.join(' ')
}

/**
 * Converts multiple polygon contours to one SVG path.
 * @param {{ x: number, y: number }[][]} contours Polygon contours.
 * @returns {string}
 */
export function pathFromContours(contours) {
    return (Array.isArray(contours) ? contours : [])
        .map((points) => pathFromPoints(points, true))
        .filter(Boolean)
        .join(' ')
}

/**
 * Converts a KiCad start/mid/end circular arc to SVG arc syntax.
 * @param {{ start: object, mid: object, end: object }} drawing
 * @returns {string}
 */
export function arcPath(drawing) {
    const arc = KicadArcGeometry.fromThreePoints(
        drawing.start,
        drawing.mid,
        drawing.end
    )
    const start = `M ${formatNumber(drawing.start.x)} ${formatNumber(drawing.start.y)}`

    if (!arc) {
        return `${start} Q ${formatNumber(drawing.mid.x)} ${formatNumber(drawing.mid.y)} ${formatNumber(drawing.end.x)} ${formatNumber(drawing.end.y)}`
    }

    return [
        start,
        'A',
        formatNumber(arc.radius),
        formatNumber(arc.radius),
        '0',
        arc.largeArc ? '1' : '0',
        arc.sweep ? '1' : '0',
        formatNumber(drawing.end.x),
        formatNumber(drawing.end.y)
    ].join(' ')
}

/**
 * Converts a cubic curve to SVG path syntax.
 * @param {{ points: object[] }} drawing
 * @returns {string}
 */
export function curvePath(drawing) {
    const [start, firstControl, secondControl, end] = drawing.points || []
    if (!start || !firstControl || !secondControl || !end) {
        return pathFromPoints(drawing.points || [], false)
    }

    return [
        'M',
        formatNumber(start.x),
        formatNumber(start.y),
        'C',
        formatNumber(firstControl.x),
        formatNumber(firstControl.y),
        formatNumber(secondControl.x),
        formatNumber(secondControl.y),
        formatNumber(end.x),
        formatNumber(end.y)
    ].join(' ')
}

/**
 * Formats a number for compact SVG output.
 * @param {number} value Number.
 * @returns {string}
 */
function formatNumber(value) {
    return SvgTextFormat.number(value, 4)
}
