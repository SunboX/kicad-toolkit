// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const OPENING_TYPE = 'pcb_solder_paste'
const CUSTOM_ANCHOR_SIZE = 0.2
// Two angles closer than this many degrees are drawn the same way.
const ANGLE_TOLERANCE = 0.001

/**
 * Reads the shape, the size, the angle, and the drill of pads and holes.
 *
 * KiCad places a pad by its hole and states how far the copper lies beside it,
 * in the frame of the turned pad. CircuitJSON places the copper and states how
 * far the hole lies beside it, in the frame of the board.
 */
export class CircuitJsonKicadProjectPcbPadGeometry {
    /**
     * Resolves a KiCad pad type.
     * @param {object} pad Pad or hole element.
     * @returns {'np_thru_hole' | 'thru_hole' | 'smd'}
     */
    static type(pad) {
        if (pad?.type === 'pcb_hole') return 'np_thru_hole'
        return CircuitJsonKicadProjectPcbPadGeometry.hasDrill(pad)
            ? 'thru_hole'
            : 'smd'
    }

    /**
     * Resolves a KiCad pad shape.
     * @param {object} pad Pad or hole element.
     * @returns {'circle' | 'custom' | 'oval' | 'rect' | 'roundrect'}
     */
    static shape(pad) {
        const Geometry = CircuitJsonKicadProjectPcbPadGeometry
        const shape = Utils.text(
            pad.shape || pad.hole_shape || pad.shapeTopName
        ).toLowerCase()
        if (Geometry.outline(pad).length >= 3) return 'custom'
        if (Geometry.#isBareHole(pad)) {
            return Geometry.drill(pad).isOval ? 'oval' : 'circle'
        }
        if (pad?.type === 'pcb_plated_hole' && shape.includes('rect')) {
            return Geometry.#roundedShape(pad)
        }
        if (
            pad?.type !== 'pcb_plated_hole' &&
            pad?.type !== 'pcb_hole' &&
            Geometry.roundrectRatio(pad)
        ) {
            return 'roundrect'
        }
        if (shape.includes('circle')) return 'circle'
        if (shape.includes('pill') || shape.includes('oval')) return 'oval'
        const { width, height } = Geometry.size(pad)
        return Geometry.hasDrill(pad) && width === height ? 'circle' : 'rect'
    }

    /**
     * Resolves the size of the copper before it is turned. KiCad opens no file
     * with a pad of the size zero, so a hole without copper has its own size.
     * @param {object} pad Pad element.
     * @returns {{ width: number, height: number }}
     */
    static size(pad) {
        const Geometry = CircuitJsonKicadProjectPcbPadGeometry
        if (Geometry.outline(pad).length >= 3) {
            // The outline is the copper. The anchor only has to lie inside.
            const size =
                (Geometry.hasDrill(pad) && Geometry.drill(pad).diameter) ||
                CUSTOM_ANCHOR_SIZE
            return { width: size, height: size }
        }
        if (Geometry.#isBareHole(pad)) {
            const { width, height } = Geometry.drill(pad)
            return { width, height }
        }
        return Geometry.#statedSize(pad)
    }

    /**
     * Returns whether a pad has neither copper nor a hole. Nothing of it can
     * be seen, and KiCad opens no file that holds it.
     * @param {object} pad Pad or hole element.
     * @returns {boolean}
     */
    static isEmpty(pad) {
        const { width, height } =
            CircuitJsonKicadProjectPcbPadGeometry.size(pad)
        return !(width > 0 && height > 0)
    }

    /**
     * Reads the size that a row states for its copper.
     * @param {object} pad Pad element.
     * @returns {{ width: number, height: number }}
     */
    static #statedSize(pad) {
        const round = Utils.number(pad.radius, 0.5) * 2
        const side = (name) =>
            Utils.number(
                pad[name] ??
                    pad['outer_' + name] ??
                    pad['rect_pad_' + name] ??
                    pad.outer_diameter ??
                    pad.diameter ??
                    pad.hole_diameter ??
                    pad['hole_' + name],
                round
            )
        return { width: side('width'), height: side('height') }
    }

    /**
     * Resolves the angle of the copper as seen from the top.
     * @param {object} pad Pad or hole element.
     * @returns {number}
     */
    static angle(pad) {
        // An outline is stated as it lies on the board.
        if (
            CircuitJsonKicadProjectPcbPadGeometry.outline(pad).length >= 3 &&
            pad.type !== 'pcb_plated_hole'
        ) {
            return 0
        }
        return Utils.number(
            pad.rect_ccw_rotation ??
                pad.ccw_rotation ??
                pad.rotation ??
                pad.hole_ccw_rotation,
            0
        )
    }

    /**
     * Resolves the drill in the frame of the turned pad. KiCad turns a slot
     * together with its pad, so the nearest quarter turn between both decides
     * which side of the slot is the long one.
     * @param {object} pad Pad or hole element.
     * @returns {{ isOval: boolean, diameter: number, width: number, height: number }}
     */
    static drill(pad) {
        const shape = Utils.text(pad.shape) + ' ' + Utils.text(pad.hole_shape)
        const width = Utils.number(pad.hole_width, NaN)
        const height = Utils.number(pad.hole_height, NaN)
        if (
            Number.isFinite(width) &&
            Number.isFinite(height) &&
            /pill|oval/iu.test(shape)
        ) {
            const beside =
                CircuitJsonKicadProjectPcbPadGeometry.#isSlotBesidePad(pad)
            return {
                isOval: true,
                diameter: Math.min(width, height),
                width: beside ? height : width,
                height: beside ? width : height
            }
        }
        const diameter = Utils.number(
            pad.hole_diameter ?? pad.drill ?? pad.holeDiameter,
            Math.min(
                Utils.number(width, 0.8),
                Utils.number(height, Utils.number(width, 0.8))
            )
        )
        return { isOval: false, diameter, width: diameter, height: diameter }
    }

    /**
     * Resolves the place of the hole, by which KiCad places a pad.
     * @param {object} pad Pad or hole element.
     * @param {{ x: number, y: number }} center Place of the copper.
     * @returns {{ x: number, y: number }}
     */
    static anchor(pad, center) {
        return {
            x: Utils.round(center.x + Utils.number(pad.hole_offset_x, 0)),
            y: Utils.round(center.y + Utils.number(pad.hole_offset_y, 0))
        }
    }

    /**
     * Resolves how far the copper lies beside its hole, in the frame of the
     * turned pad with `y` pointing down.
     * @param {object} pad Pad or hole element.
     * @returns {{ x: number, y: number } | null}
     */
    static copperOffset(pad) {
        const x = -Utils.number(pad.hole_offset_x, 0)
        const y = -Utils.number(pad.hole_offset_y, 0)
        if (x === 0 && y === 0) return null
        if (CircuitJsonKicadProjectPcbPadGeometry.#isBareHole(pad)) return null
        return CircuitJsonKicadProjectPcbPadGeometry.#localVector(
            { x, y },
            CircuitJsonKicadProjectPcbPadGeometry.angle(pad)
        )
    }

    /**
     * Resolves the outline of the copper, counted from its place, in the frame
     * of the turned pad with `y` pointing down.
     * @param {object} pad Pad element.
     * @param {{ x: number, y: number }} center Place of the copper.
     * @returns {{ x: number, y: number }[]}
     */
    static localOutline(pad, center) {
        const Geometry = CircuitJsonKicadProjectPcbPadGeometry
        const angle = Geometry.angle(pad)
        const origin = pad.type === 'pcb_plated_hole' ? { x: 0, y: 0 } : center
        return Geometry.outline(pad).map((point) =>
            Geometry.#localVector(
                { x: point.x - origin.x, y: point.y - origin.y },
                angle
            )
        )
    }

    /**
     * Reads the outline that a row states for its copper.
     * @param {object} pad Pad element.
     * @returns {{ x: number, y: number }[]}
     */
    static outline(pad) {
        if (pad?.type === 'pcb_plated_hole') {
            return Utils.points(pad, ['pad_outline'])
        }
        if (pad?.type === OPENING_TYPE) return Utils.points(pad)
        const shape = Utils.text(pad?.shape || pad?.shapeTopName).toLowerCase()
        return shape === 'polygon' ? Utils.points(pad) : []
    }

    /**
     * Resolves a round-rectangle ratio.
     * @param {object} pad Pad element.
     * @returns {number}
     */
    static roundrectRatio(pad) {
        const shape = Utils.text(pad.shape).toLowerCase()
        const radius = Utils.number(
            pad.corner_radius ?? pad.rect_border_radius,
            shape.includes('pill') ? Utils.number(pad.radius, 0) : 0
        )
        const { width, height } =
            CircuitJsonKicadProjectPcbPadGeometry.size(pad)
        const minor = Math.min(width, height)
        if (!minor) return 0
        return Utils.round(Math.min(0.5, Math.max(0, radius / minor)))
    }

    /**
     * Checks whether a pad has drill geometry.
     * @param {object} pad Pad or hole element.
     * @returns {boolean}
     */
    static hasDrill(pad) {
        if (pad?.type === OPENING_TYPE) return false
        return (
            pad?.type === 'pcb_hole' ||
            pad?.type === 'pcb_plated_hole' ||
            pad?.hole_diameter !== undefined ||
            pad?.hole_width !== undefined ||
            pad?.drill !== undefined ||
            pad?.holeDiameter !== undefined
        )
    }

    /**
     * Returns whether a pad is a hole whose copper has no size.
     * @param {object} pad Pad or hole element.
     * @returns {boolean}
     */
    static #isBareHole(pad) {
        const Geometry = CircuitJsonKicadProjectPcbPadGeometry
        if (!Geometry.hasDrill(pad)) return false
        const { width, height } = Geometry.#statedSize(pad)
        return !(width > 0 && height > 0)
    }

    /**
     * Names the shape of a rectangle by the size of its rounded corners.
     * @param {object} pad Plated hole with rectangular copper.
     * @returns {'circle' | 'oval' | 'rect' | 'roundrect'}
     */
    static #roundedShape(pad) {
        const ratio = CircuitJsonKicadProjectPcbPadGeometry.roundrectRatio(pad)
        if (!ratio) return 'rect'
        if (ratio < 0.5) return 'roundrect'
        const { width, height } =
            CircuitJsonKicadProjectPcbPadGeometry.size(pad)
        return width === height ? 'circle' : 'oval'
    }

    /**
     * Returns whether a slot lies across the width of its pad.
     * @param {object} pad Pad or hole element.
     * @returns {boolean}
     */
    static #isSlotBesidePad(pad) {
        const slot = Utils.number(
            pad.hole_ccw_rotation ?? pad.ccw_rotation ?? pad.rotation,
            0
        )
        const turn =
            (((slot - CircuitJsonKicadProjectPcbPadGeometry.angle(pad)) % 180) +
                180) %
            180
        return turn > 45 + ANGLE_TOLERANCE && turn < 135 - ANGLE_TOLERANCE
    }

    /**
     * Turns a distance on the board into the frame of a turned pad.
     * @param {{ x: number, y: number }} vector Distance with `y` pointing up.
     * @param {number} angle Counter-clockwise angle of the pad in degrees.
     * @returns {{ x: number, y: number }} Distance with `y` pointing down.
     */
    static #localVector(vector, angle) {
        const radians = (angle * Math.PI) / 180
        const cos = Math.cos(radians)
        const sin = Math.sin(radians)
        return {
            x: Utils.round(vector.x * cos + vector.y * sin),
            y: Utils.round(vector.x * sin - vector.y * cos)
        }
    }
}
