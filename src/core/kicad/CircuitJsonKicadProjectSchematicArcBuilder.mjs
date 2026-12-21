// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicStyle as Style } from './CircuitJsonKicadProjectSchematicStyle.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const FULL_TURN = 360

/**
 * Builds KiCad schematic arc nodes from CircuitJSON arc primitives.
 */
export class CircuitJsonKicadProjectSchematicArcBuilder {
    /**
     * Builds one arc node. An arc all the way round is a circle in KiCad.
     * @param {object} element Source arc element.
     * @param {{ point: (point: { x: number, y: number }) => { x: number, y: number }, length: (length: number) => number, isYDown?: boolean, uuid?: string }} place Place of the shape.
     * @returns {Array | null}
     */
    static node(element, place) {
        const arc = CircuitJsonKicadProjectSchematicArcBuilder.#geometry(
            element,
            place.isYDown !== false
        )
        if (!arc) return null
        const style = [
            Style.strokeNode(element, place.length),
            Style.fillNode(element),
            ...(place.uuid ? [['uuid', place.uuid]] : [])
        ]
        if (arc.isCircle) {
            const center = place.point(arc.center)
            return [
                'circle',
                ['center', center.x, center.y],
                ['radius', place.length(arc.radius)],
                ...style
            ]
        }

        const start = place.point(arc.start)
        const mid = place.point(arc.mid)
        const end = place.point(arc.end)
        return [
            'arc',
            ['start', start.x, start.y],
            ['mid', mid.x, mid.y],
            ['end', end.x, end.y],
            ...style
        ]
    }

    /**
     * Resolves the three control points of an arc, or its circle. The direction
     * names the turn a reader sees. Angles grow clockwise where `y` counts down
     * and counter-clockwise where it counts up.
     * @param {object} element Source arc element.
     * @param {boolean} isYDown Whether `y` counts down in the source.
     * @returns {{ start: { x: number, y: number }, mid: { x: number, y: number }, end: { x: number, y: number } } | { isCircle: true, center: { x: number, y: number }, radius: number } | null}
     */
    static #geometry(element, isYDown) {
        const explicit = {
            start: Utils.point(element.start),
            mid: Utils.point(element.mid),
            end: Utils.point(element.end)
        }
        if (explicit.start && explicit.mid && explicit.end) return explicit

        const center = Utils.point(element.center || element)
        const radius = Utils.number(
            element.radius,
            Utils.number(element.diameter, 0) / 2
        )
        if (!center || radius <= 0) return null

        const start = CircuitJsonKicadProjectSchematicArcBuilder.#angle(
            element,
            'start',
            0
        )
        const end = CircuitJsonKicadProjectSchematicArcBuilder.#angle(
            element,
            'end',
            FULL_TURN
        )
        const isClockwise = element.direction === 'clockwise'
        const sign = isClockwise === isYDown ? 1 : -1
        const turn = (end - start) * sign
        const span = ((turn % FULL_TURN) + FULL_TURN) % FULL_TURN
        if (!span) return { isCircle: true, center, radius }

        const [startPoint, mid, endPoint] = [
            start,
            start + (sign * span) / 2,
            end
        ].map((angle) =>
            CircuitJsonKicadProjectSchematicArcBuilder.#polarPoint(
                center,
                radius,
                angle
            )
        )
        return { start: startPoint, mid, end: endPoint }
    }

    /**
     * Resolves a start or end angle in degrees.
     * @param {object} element Arc element.
     * @param {'start' | 'end'} key Angle key.
     * @param {number} fallback Angle of a row that states none.
     * @returns {number}
     */
    static #angle(element, key, fallback) {
        const pascalKey = key === 'start' ? 'startAngle' : 'endAngle'
        const snakeKey = key === 'start' ? 'start_angle' : 'end_angle'
        return Utils.number(
            element[pascalKey + 'Degrees'] ??
                element[snakeKey + '_degrees'] ??
                element[pascalKey] ??
                element[snakeKey],
            fallback
        )
    }

    /**
     * Builds one point on a polar circle.
     * @param {{ x: number, y: number }} center Arc center.
     * @param {number} radius Arc radius.
     * @param {number} angleDegrees Arc angle in degrees.
     * @returns {{ x: number, y: number }}
     */
    static #polarPoint(center, radius, angleDegrees) {
        const radians = (angleDegrees * Math.PI) / 180
        return {
            x: Utils.round(center.x + Math.cos(radians) * radius),
            y: Utils.round(center.y + Math.sin(radians) * radius)
        }
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicArcBuilder.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicArcBuilder)
