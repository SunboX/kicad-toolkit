// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from './Geometry.mjs'
import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadArcTolerance } from './KicadArcTolerance.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const { child, children, numberValue, vec2 } = SExpressionTree

/** Reads placement from the footprint itself, independently of its models. */
export class KicadFootprintTransform {
    /**
     * Both forms give an origin in millimeters and an angle in degrees.
     * KiCad reads them in file order. A model's own rotation and scale are
     * separate and must never affect its footprint.
     * @param {Array} footprint Footprint or legacy module.
     * @returns {{ x: number, y: number, rotation: number, scaleX: number, scaleY: number }}
     */
    static read(footprint) {
        let origin = { x: 0, y: 0 }
        let rotation = 0
        let scaleX = 1
        let scaleY = 1
        for (const field of children(footprint, ['at', 'transform'])) {
            if (field[0] === 'at') {
                origin = vec2(field)
                rotation = numberValue(field[3], rotation)
                continue
            }
            origin = vec2(child(field, 'translate'))
            rotation = numberValue(child(field, 'rotate'), 0)
            const scale = child(field, 'scale')
            if (scale) {
                scaleX = numberValue(scale[1], 1)
                scaleY = numberValue(scale[2], 1)
            }
        }
        return {
            ...origin,
            rotation,
            scaleX: scaleX > 0 ? scaleX : 1,
            scaleY: scaleY > 0 ? scaleY : 1
        }
    }

    /** Returns the mean scale that KiCad uses for line widths. */
    static linearScale({ scaleX = 1, scaleY = 1 } = {}) {
        return (scaleX + scaleY) / 2
    }

    /**
     * Approximates an ellipse as a polygon and an open elliptical arc as
     * connected line segments. Three scaled points alone would give a circle.
     * @param {object} shape A local circle or three-point arc.
     * @param {object} transform Footprint or pad frame.
     * @returns {object[]} Geometry in the target frame.
     */
    static stretchedArc(shape, transform) {
        const { center, end } = shape
        const start = center ? end : shape.start
        const mid = center
            ? { x: 2 * center.x - end.x, y: 2 * center.y - end.y }
            : shape.mid
        const radius =
            KicadArcGeometry.fromThreePoints(start, mid, end)?.radius ??
            Geometry.distance(start, mid) / 2
        const sampling = KicadArcTolerance.sampling(
            radius * Math.max(transform.scaleX, transform.scaleY),
            0.002
        )
        const frame = { ...transform, rotation: -transform.rotation }
        const points = KicadArcGeometry.toPolyline(
            start,
            mid,
            end,
            sampling
        ).map((point) => Geometry.transformPoint(point, frame))
        if (center) return [{ type: 'polygon', points: points.slice(0, -1) }]
        return points
            .slice(1)
            .map((end, i) => ({ type: 'line', start: points[i], end }))
    }
}
