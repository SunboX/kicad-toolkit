// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const VRML_UNIT_MM = 2.54
const GLTF_UNIT_MM = 1000

/**
 * Knows the length that KiCad gives one unit of a 3D model file.
 */
export class KicadModelUnit {
    /**
     * Resolves the millimeters of one model unit. VRML files state no unit, and
     * KiCad counts them in tenths of an inch. glTF counts in meters. Every
     * other format is in millimeters or states its own unit.
     * @param {unknown} path Path or URL of the model file.
     * @returns {number}
     */
    static millimeters(path) {
        const cleanPath = String(path || '').split(/[?#]/u)[0]
        if (/\.(?:wrl|wrz|vrml)$/iu.test(cleanPath)) return VRML_UNIT_MM
        return /\.(?:glb|gltf)$/iu.test(cleanPath) ? GLTF_UNIT_MM : 1
    }
}

Object.freeze(KicadModelUnit.prototype)
Object.freeze(KicadModelUnit)
