// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Moves points of a library symbol to their places on a sheet. A library
 * counts upwards, a sheet downwards.
 */
export class KicadSchematicSymbolTransform {
    /**
     * Transforms one local symbol point.
     * @param {{ x: number, y: number }} point Local point.
     * @param {{ x: number, y: number, rotation?: number, mirror?: string }} transform Placement of the symbol.
     * @returns {{ x: number, y: number }}
     */
    static point(point, transform) {
        const mirrored = KicadSchematicSymbolTransform.#mirrored(
            point,
            transform.mirror
        )
        const local = { x: mirrored.x, y: -mirrored.y }
        const radians = KicadSchematicSymbolTransform.#radians(transform)
        const cos = Math.cos(radians)
        const sin = Math.sin(radians)
        const x = local.x * cos - local.y * sin
        const y = local.x * sin + local.y * cos
        return {
            x: transform.x + x,
            y: transform.y + y
        }
    }

    /**
     * Returns the frame between two local corners on the sheet.
     * @param {{ start: { x: number, y: number }, end: { x: number, y: number } }} corners Local corners.
     * @param {{ x: number, y: number, rotation?: number, mirror?: string }} transform Placement of the symbol.
     * @returns {{ x: number, y: number, width: number, height: number }}
     */
    static frame(corners, transform) {
        const start = KicadSchematicSymbolTransform.point(
            corners.start,
            transform
        )
        const end = KicadSchematicSymbolTransform.point(corners.end, transform)
        return {
            x: Math.min(start.x, end.x),
            y: Math.min(start.y, end.y),
            width: Math.abs(end.x - start.x),
            height: Math.abs(end.y - start.y)
        }
    }

    /**
     * Resolves symbol rotation in screen-space after KiCad mirroring.
     * @param {{ rotation?: number, mirror?: string }} transform Placement of the symbol.
     * @returns {number}
     */
    static #radians(transform) {
        const rotation = Number(transform.rotation) || 0
        const direction = transform.mirror ? 1 : -1
        return direction * rotation * (Math.PI / 180)
    }

    /**
     * Applies KiCad symbol mirror to a local point.
     * @param {{ x: number, y: number }} point Local point.
     * @param {string | undefined} mirror Mirror token.
     * @returns {{ x: number, y: number }}
     */
    static #mirrored(point, mirror) {
        if (mirror === 'x') return { x: point.x, y: -point.y }
        if (mirror === 'y') return { x: -point.x, y: point.y }
        return point
    }
}

Object.freeze(KicadSchematicSymbolTransform.prototype)
Object.freeze(KicadSchematicSymbolTransform)
