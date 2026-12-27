// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadArcGeometry } from '../core/kicad/KicadArcGeometry.mjs'
import { KicadBoardEdge } from '../core/kicad/KicadBoardEdge.mjs'
import { NumberExtent } from '../core/kicad/NumberExtent.mjs'
import { SvgTextFormat } from './SvgTextFormat.mjs'

const minStrokeWidth = 0.08

/**
 * Builds the SVG path of a board from KiCad Edge.Cuts primitives.
 */
export class PcbSvgBoardOutlineBuilder {
    /** Smallest area in square millimeters that a board can have. */
    static #MIN_AREA = 1e-6

    /**
     * Builds one path from all contours of the board edge. With the fill rule
     * `evenodd` a contour within another one is a cutout, and one within a
     * cutout is board again, as in KiCad. An open contour gets no line across
     * its gap, but is filled as if it had one.
     * @param {object[]} outlines Board outline primitives.
     * @returns {{ d: string, strokeWidth: number, isCompound: boolean } | null} Null when the edge surrounds nothing.
     */
    static build(outlines) {
        const contours = KicadBoardEdge.distinct(
            KicadBoardEdge.contours(outlines)
        )
        if (!(contours[0]?.area >= PcbSvgBoardOutlineBuilder.#MIN_AREA)) {
            return null
        }

        return {
            d: contours
                .map((contour) => PcbSvgBoardOutlineBuilder.#path(contour))
                .join(' '),
            strokeWidth: Math.max(
                minStrokeWidth,
                NumberExtent.max(
                    contours.flatMap(({ shapes }) =>
                        shapes.map(
                            ({ strokeWidth }) =>
                                Number(strokeWidth) || minStrokeWidth
                        )
                    )
                )
            ),
            isCompound: contours.length > 1
        }
    }

    /**
     * Renders the path of one contour.
     * @param {{ shapes: object[], isClosed: boolean }} contour Contour.
     * @returns {string}
     */
    static #path({ shapes, isClosed }) {
        const [first] = shapes
        const start =
            first.type === 'circle'
                ? { x: first.center.x - first.radius, y: first.center.y }
                : (first.points?.[0] ?? first.start)
        return [
            `M ${formatPoint(start)}`,
            ...shapes.map((shape) => PcbSvgBoardOutlineBuilder.#command(shape)),
            ...(isClosed ? ['Z'] : [])
        ].join(' ')
    }

    /**
     * Renders the path command that draws a shape from its start.
     * @param {object} shape Outline shape.
     * @returns {string}
     */
    static #command(shape) {
        const { type, end, center, radius, points } = shape
        if (type === 'line') return `L ${formatPoint(end)}`
        if (type === 'arc') return PcbSvgBoardOutlineBuilder.#arcCommand(shape)
        if (type === 'circle') {
            return [radius, -radius]
                .map((offset) =>
                    halfCircle(radius, { x: center.x + offset, y: center.y })
                )
                .join(' ')
        }

        const rest = points.slice(1)
        return type === 'curve' && rest.length === 3
            ? `C ${rest.map(formatPoint).join(' ')}`
            : rest.map((point) => `L ${formatPoint(point)}`).join(' ')
    }

    /**
     * Renders one SVG arc command.
     * @param {object} segment Arc segment.
     * @returns {string}
     */
    static #arcCommand({ start, mid, end }) {
        const arc = KicadArcGeometry.fromThreePoints(start, mid, end)
        if (!arc) return `Q ${formatPoint(mid)} ${formatPoint(end)}`

        return [
            'A',
            formatNumber(arc.radius),
            formatNumber(arc.radius),
            '0',
            arc.largeArc ? '1' : '0',
            arc.sweep ? '1' : '0',
            formatPoint(end)
        ].join(' ')
    }
}

/**
 * Renders the arc command of a half circle.
 * @param {number} radius Radius.
 * @param {{ x: number, y: number }} end End on the far side.
 * @returns {string}
 */
function halfCircle(radius, end) {
    return `A ${formatNumber(radius)} ${formatNumber(radius)} 0 0 1 ${formatPoint(end)}`
}

/**
 * Formats a point for compact SVG output.
 * @param {{ x: number, y: number }} point Point.
 * @returns {string}
 */
function formatPoint(point) {
    return `${formatNumber(point.x)} ${formatNumber(point.y)}`
}

/**
 * Formats a number for compact SVG output.
 * @param {number} value Number.
 * @returns {string}
 */
function formatNumber(value) {
    return SvgTextFormat.number(value, 4)
}
