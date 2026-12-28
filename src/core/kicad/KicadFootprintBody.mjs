// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { PcbScene3dPackages } from '../../PcbScene3dPackages.mjs'
import { KicadArcGeometry } from './KicadArcGeometry.mjs'
import { KicadSchematicBezier } from './KicadSchematicBezier.mjs'

const MM_PER_MIL = 0.0254

/** The body on a fabrication drawing is often offset from the placement anchor. */
export class KicadFootprintBody {
    /**
     * Older boards can record the population instruction as the entire value.
     * @param {object} component Placed part.
     * @returns {boolean} Whether the pads must remain bare.
     */
    static omitted(component) {
        return (
            component.doNotPopulate === true ||
            component.dnp === true ||
            /^(DNF|DNP)$/iu.test(String(component.value || '').trim())
        )
    }

    /**
     * Measures a package in its local axes, keeping the middle in the board's
     * original coordinate system. All dimensions in the result are in mm.
     * @param {object} component Wrapped footprint.
     * @param {object} [footprint] Source footprint at the same index.
     * @returns {object|null} Fabrication body, if the active face supplies one.
     */
    static measure(component, footprint) {
        if (!footprint?.pads?.length || component.footprintId !== footprint.id)
            return null
        const layer = footprint.side === 'back' ? 'B.Fab' : 'F.Fab'
        const angle = (Number(footprint.rotation || 0) * Math.PI) / 180
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        let left = Infinity
        let bottom = Infinity
        let right = -Infinity
        let top = -Infinity
        for (const drawing of footprint.drawings || []) {
            if (drawing.layer !== layer) continue
            // The line of a circle reaches one radius beyond its center to
            // each side, however the footprint is turned.
            const reach = drawing.type === 'circle' ? drawing.radius : 0
            for (const point of KicadFootprintBody.#pointsAlong(drawing)) {
                if (!point) continue
                const dx = point.x - footprint.x
                const dy = footprint.y - point.y
                const x = dx * cos + dy * sin
                const y = dy * cos - dx * sin
                left = Math.min(left, x - reach)
                right = Math.max(right, x + reach)
                bottom = Math.min(bottom, y - reach)
                top = Math.max(top, y + reach)
            }
        }

        const width = right - left
        const depth = top - bottom
        if (
            !(
                width > MM_PER_MIL &&
                depth > MM_PER_MIL &&
                Number.isFinite(width + depth)
            )
        )
            return null
        const x = (left + right) / 2
        const y = (bottom + top) / 2
        const center = {
            x: footprint.x + x * cos - y * sin,
            y: footprint.y - x * sin - y * cos
        }
        const { family, sizeMil } = PcbScene3dPackages.resolve(component)
        const header = KicadFootprintBody.#header(footprint, width, depth)
        return {
            center,
            size: {
                x: width,
                y: depth,
                z: header ? header.pitch * 0.45 : sizeMil.height * MM_PER_MIL
            },
            family: header ? 'header' : family,
            ...(header ? { pin_grid: header } : {}),
            ...(family === 'chip' && footprint.pads.length === 2
                ? { passive_chip: true }
                : {})
        }
    }

    /**
     * Lists points that show how far a drawing reaches. Arcs and curves bulge
     * beyond their ends, so they are followed in small steps.
     * @param {object} drawing Drawing of a footprint.
     * @returns {{ x: number, y: number }[]} Only the center for a circle.
     */
    static #pointsAlong({ type, start, mid, end, center, points }) {
        if (type === 'line') return [start, end]
        if (type === 'circle') return [center]
        if (type === 'arc') {
            return KicadArcGeometry.toPolyline(start, mid, end, {
                maxSegmentDegrees: 1
            })
        }
        if (type === 'curve') return KicadSchematicBezier.points(points)
        return points || []
    }

    /**
     * Reads a standard vertical header only when all through pins agree with
     * the package size and with the limits of the procedural pin generator.
     * @param {object} footprint Raw KiCad footprint.
     * @param {number} width Width in mm.
     * @param {number} depth Depth in mm.
     * @returns {{ rows: number, count: number, pitch: number }|null} Pin grid.
     */
    static #header(footprint, width, depth) {
        const grid =
            /PinHeader_([12])x(\d{1,3})_P(\d+(?:\.\d+)?)mm_Vertical$/iu.exec(
                footprint.libraryName
            )
        if (!grid) return null
        const rows = Number(grid[1])
        const columns = Number(grid[2])
        const count = rows * columns
        const pitch = Number(grid[3])
        if (
            count !== footprint.pads.length ||
            count > 160 ||
            pitch < 40 * MM_PER_MIL ||
            rows * pitch > width + MM_PER_MIL ||
            columns * pitch > depth + MM_PER_MIL ||
            !footprint.pads.every((pad) => pad.drill > 0)
        )
            return null
        return { rows, count, pitch }
    }
}
