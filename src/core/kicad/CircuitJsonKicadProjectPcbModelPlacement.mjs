// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Converts the place and the turn of a 3D model from the board into the frame
 * of its footprint.
 *
 * CircuitJSON turns a model about `z`, `y`, and `x` in this order. KiCad
 * counts the angles clockwise and turns about `x`, `y`, and `z`. It stores
 * them for the footprint on the top, and turns a footprint on the bottom over
 * its horizontal axis together with its models.
 */
export class CircuitJsonKicadProjectPcbModelPlacement {
    /**
     * Resolves offset and angles of a model in its footprint.
     * @param {{ x: number, y: number, z: number, rotation: number, isBottom: boolean }} footprint Place of the footprint on the surface of its side.
     * @param {{ position: { x: number, y: number, z: number }, origin: { x: number, y: number, z: number }, rotation: { x: number, y: number, z: number } }} model Place of the model on the board, and the point of the model that lies there.
     * @returns {{ offset: { x: number, y: number, z: number }, rotate: { x: number, y: number, z: number } }}
     */
    static local(footprint, model) {
        const Placement = CircuitJsonKicadProjectPcbModelPlacement
        const toFootprint = Placement.#product(
            Placement.#turn('x', footprint.isBottom ? 180 : 0),
            Placement.#turn('z', -footprint.rotation)
        )
        const turned = Placement.#product(
            toFootprint,
            Placement.#product(
                Placement.#turn('x', model.rotation.x),
                Placement.#product(
                    Placement.#turn('y', model.rotation.y),
                    Placement.#turn('z', model.rotation.z)
                )
            )
        )
        const place = Placement.#apply(toFootprint, [
            model.position.x - footprint.x,
            model.position.y - footprint.y,
            model.position.z - footprint.z
        ])
        const origin = Placement.#apply(turned, [
            model.origin.x,
            model.origin.y,
            model.origin.z
        ])
        const [x, y, z] = place.map((value, index) =>
            Utils.round(value - origin[index])
        )
        return { offset: { x, y, z }, rotate: Placement.#kicadAngles(turned) }
    }

    /**
     * Reads the angles KiCad needs for a turn.
     * @param {number[][]} matrix Turn of the model in its footprint.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #kicadAngles(matrix) {
        const sine = Math.max(-1, Math.min(1, -matrix[2][0]))
        const isUpended = Math.abs(sine) > 1 - 1e-9
        const x = isUpended ? 0 : Math.atan2(matrix[2][1], matrix[2][2])
        const z = isUpended
            ? Math.atan2(-matrix[0][1], matrix[1][1])
            : Math.atan2(matrix[1][0], matrix[0][0])
        const degrees = (value) => Utils.round((-value * 180) / Math.PI) || 0
        return { x: degrees(x), y: degrees(Math.asin(sine)), z: degrees(z) }
    }

    /**
     * Builds the counter-clockwise turn about one axis.
     * @param {'x' | 'y' | 'z'} axis Axis.
     * @param {number} degrees Angle in degrees.
     * @returns {number[][]}
     */
    static #turn(axis, degrees) {
        const cos = Math.cos((degrees * Math.PI) / 180)
        const sin = Math.sin((degrees * Math.PI) / 180)
        if (axis === 'x') {
            return [
                [1, 0, 0],
                [0, cos, -sin],
                [0, sin, cos]
            ]
        }
        if (axis === 'y') {
            return [
                [cos, 0, sin],
                [0, 1, 0],
                [-sin, 0, cos]
            ]
        }
        return [
            [cos, -sin, 0],
            [sin, cos, 0],
            [0, 0, 1]
        ]
    }

    /**
     * Combines two turns. The right one comes first.
     * @param {number[][]} left Second turn.
     * @param {number[][]} right First turn.
     * @returns {number[][]}
     */
    static #product(left, right) {
        return left.map((row) =>
            [0, 1, 2].map((column) =>
                row.reduce(
                    (sum, value, index) => sum + value * right[index][column],
                    0
                )
            )
        )
    }

    /**
     * Turns one vector.
     * @param {number[][]} matrix Turn.
     * @param {number[]} vector Vector.
     * @returns {number[]}
     */
    static #apply(matrix, vector) {
        return matrix.map((row) =>
            row.reduce((sum, value, index) => sum + value * vector[index], 0)
        )
    }
}
