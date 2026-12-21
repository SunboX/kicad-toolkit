// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// `y + slope * x` stays the same along every line of a direction.
const SLOPES = new Map([
    ['hatch', [1]],
    ['reverse_hatch', [-1]],
    ['cross_hatch', [1, -1]]
])
const DEFAULT_STROKE_WIDTH = 0.1524
const STEPS_PER_CORNER = 16

/** Builds the lines with which KiCad 10 hatches a shape. */
export class KicadSchematicHatch {
    /**
     * Returns the lines of a hatched shape. KiCad hatches the rectangles and
     * circles of a sheet and leaves every other shape empty, also a rectangle
     * or a circle of a symbol.
     * @param {Record<string, any>} shape Shape row with its `shapeType`.
     * @returns {{ x: number, y: number }[][]} Both ends of every line.
     */
    static lines(shape) {
        const slopes = SLOPES.get(String(shape.fill).toLowerCase())
        const strokeWidth = Number(shape.lineWidth) || DEFAULT_STROKE_WIDTH
        if (!slopes || shape.ownerIndex || strokeWidth < 0) return []

        const box = roundedBox(shape)
        if (!box) return []
        // The second value keeps the number of lines small in a large shape
        // with a thin outline.
        const spacing = Math.max(
            strokeWidth * 20,
            Math.max(box.width, box.height) / 100
        )
        const outline = boxOutline(box)
        if (slopes.length === 1) {
            return linesAcross(outline, slopes[0], spacing, 0)
        }
        // A cross hatch is what remains around square holes. The spacing is
        // the distance of these holes, so it counts across the lines and not
        // along an axis, and a line begins where a hole ends.
        const halfLine = (strokeWidth / 4) * Math.SQRT2
        return slopes.flatMap((slope) =>
            linesAcross(outline, slope, spacing * Math.SQRT2, -slope * halfLine)
        )
    }
}

/**
 * Describes a rectangle or a circle as a box with rounded corners.
 * @param {Record<string, any>} shape Shape row.
 * @returns {{ x: number, y: number, width: number, height: number, radius: number } | null}
 */
function roundedBox(shape) {
    if (shape.shapeType === 'ellipse') {
        const radius = Number(shape.radiusX) || 0
        return {
            x: shape.x - radius,
            y: shape.y - radius,
            width: radius * 2,
            height: radius * 2,
            radius
        }
    }
    if (shape.shapeType !== 'rectangle') return null
    const { x, y, width, height } = shape
    const radius = Math.min(Number(shape.radius) || 0, width / 2, height / 2)
    return { x, y, width, height, radius }
}

/**
 * Returns the points around a box, clockwise from its left side.
 * @param {{ x: number, y: number, width: number, height: number, radius: number }} box Box with rounded corners.
 * @returns {{ x: number, y: number }[]}
 */
function boxOutline({ x, y, width, height, radius }) {
    const steps = radius > 0 ? STEPS_PER_CORNER : 0
    const [left, right] = [x + radius, x + width - radius]
    const [top, bottom] = [y + radius, y + height - radius]
    return [
        [left, top],
        [right, top],
        [right, bottom],
        [left, bottom]
    ].flatMap(([centerX, centerY], corner) =>
        Array.from({ length: steps + 1 }, (_, step) => {
            const turn = corner + 2 + (steps ? step / steps : 0)
            const angle = (turn * Math.PI) / 2
            return {
                x: centerX + radius * Math.cos(angle),
                y: centerY + radius * Math.sin(angle)
            }
        })
    )
}

/**
 * Returns the parts of parallel lines that lie within a convex outline. The
 * lines start from the origin of the sheet, so neighboring shapes line up.
 * @param {{ x: number, y: number }[]} outline Points around the area.
 * @param {number} slope Direction of the lines.
 * @param {number} distance Distance of the lines along an axis.
 * @param {number} offset Distance of the first line from the origin.
 * @returns {{ x: number, y: number }[][]} Both ends of every line.
 */
function linesAcross(outline, slope, distance, offset) {
    const levels = outline.map((point) => point.y + slope * point.x - offset)
    const lines = []
    // A line through the outermost corner has no length.
    const highest = Math.max(...levels)
    const first = Math.floor(Math.min(...levels) / distance) + 1
    for (let line = first; line * distance < highest; line += 1) {
        const level = line * distance
        const ends = outline.flatMap((from, index) => {
            const next = (index + 1) % outline.length
            const [start, end] = [levels[index], levels[next]]
            if (start < level === end < level) return []
            const share = (level - start) / (end - start)
            const to = outline[next]
            return [
                {
                    x: from.x + (to.x - from.x) * share,
                    y: from.y + (to.y - from.y) * share
                }
            ]
        })
        if (ends.length === 2) lines.push(ends)
    }
    return lines
}
