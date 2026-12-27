// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Lines that stand for an arc are never longer than this, in degrees. */
const LONGEST_LINE = 10

/**
 * Chooses the short lines that stand for an arc by the distance that they may
 * leave it.
 */
export class KicadArcTolerance {
    /**
     * Builds the options of `KicadArcGeometry.toPolyline()`. The lines are never
     * longer than usual, but shorter where they would leave a large arc too far.
     * @param {number | undefined} radius Radius of the arc.
     * @param {number} tolerance Distance that a line may leave the arc, in the unit of the radius.
     * @returns {{ maxSegmentDegrees?: number }}
     */
    static sampling(radius, tolerance) {
        if (!(radius > tolerance)) return {}
        const degrees = (Math.acos(1 - tolerance / radius) * 360) / Math.PI
        return degrees < LONGEST_LINE ? { maxSegmentDegrees: degrees } : {}
    }
}
