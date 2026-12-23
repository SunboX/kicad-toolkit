// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const MILS_PER_MM = 39.37007874015748

/**
 * Resolves face-specific renderer pad fields for canonical Circuit JSON.
 */
export class CircuitJsonModelAdapterPadFace {
    /**
     * Resolves the active face's pad shape name.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {string} layer Canonical copper layer.
     * @returns {unknown}
     */
    static shapeName(pad, layer) {
        const [active, ...others] = CircuitJsonModelAdapterPadFace.#faces(layer)
        const codes = [active, ...others].map((face) =>
            CircuitJsonModelAdapterPadFace.#shapeNameFromCode(
                pad['shape' + face]
            )
        )

        return (
            pad[`shape${active}Name`] ||
            pad.shapeName ||
            pad.shape ||
            others.map((face) => pad[`shape${face}Name`]).find(Boolean) ||
            codes.find(Boolean) ||
            ''
        )
    }

    /**
     * Resolves one active-face pad dimension in renderer-model mils.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {string} layer Canonical copper layer.
     * @param {'X' | 'Y'} axis Dimension axis.
     * @returns {number}
     */
    static size(pad, layer, axis) {
        const [active, ...others] = CircuitJsonModelAdapterPadFace.#faces(layer)
        const raw = Number(pad[axis === 'X' ? 'width' : 'height'])
        const candidates = [
            pad[`size${active}${axis}`],
            pad[`size${axis}`],
            ...others.map((face) => pad[`size${face}${axis}`]),
            // Fields that a KiCad pad states itself are in millimeters.
            pad.kicadPad ? raw * MILS_PER_MM : raw
        ]

        for (const candidate of candidates) {
            const numeric = Number(candidate)
            if (Number.isFinite(numeric) && numeric > 0) return numeric
        }
        return 0
    }

    /**
     * Resolves the active face's local pad offset in renderer-model mils.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {string} layer Canonical copper layer.
     * @returns {{ x: number, y: number }}
     */
    static offset(pad, layer) {
        const [active, ...others] = CircuitJsonModelAdapterPadFace.#faces(layer)
        const [x, y] = ['X', 'Y'].map((axis) =>
            CircuitJsonModelAdapterPadFace.#firstFinite([
                pad[`offset${active}${axis}`],
                pad[`offset${axis}`],
                ...others.map((face) => pad[`offset${face}${axis}`])
            ])
        )

        return { x, y }
    }

    /**
     * Resolves the corner radius of the active face.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {string} layer Canonical copper layer.
     * @returns {unknown} Percentage as the renderer model states it.
     */
    static cornerRadius(pad, layer) {
        return pad[
            'cornerRadius' + CircuitJsonModelAdapterPadFace.#faces(layer)[0]
        ]
    }

    /**
     * Turns a distance from the frame of a pad onto the board, whose `y`
     * points down.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {{ x: number, y: number }} vector Distance in the frame of the pad.
     * @returns {{ x: number, y: number }}
     */
    static turned(pad, vector) {
        const angle = pad.shapeRotation ?? pad.rotation ?? pad.holeRotation ?? 0
        const radians = ((Number(angle) || 0) * Math.PI) / 180
        const cos = Math.cos(radians)
        const sin = Math.sin(radians)
        return {
            x: vector.x * cos - vector.y * sin,
            y: vector.x * sin + vector.y * cos
        }
    }

    /**
     * Returns whether the active pad face is covered by solder mask.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {string} layer Canonical copper layer.
     * @returns {boolean | undefined}
     */
    static coveredWithSolderMask(pad, layer) {
        const explicit =
            pad.is_covered_with_solder_mask ?? pad.covered_with_solder_mask
        if (explicit !== undefined && explicit !== null) {
            return Boolean(explicit)
        }
        // No solder mask lies on copper inside of a board.
        if (layer.startsWith('inner')) return undefined

        const tenting =
            layer === 'bottom' ? pad.isTentingBottom : pad.isTentingTop
        if (tenting !== undefined && tenting !== null) {
            return Boolean(tenting)
        }

        const sourceLayers = Array.isArray(pad.layers)
            ? pad.layers.map((value) => String(value || '').toLowerCase())
            : []
        if (!sourceLayers.length) return undefined

        const copperLayer = layer === 'bottom' ? 'b.cu' : 'f.cu'
        const maskLayer = layer === 'bottom' ? 'b.mask' : 'f.mask'
        const hasCopper =
            sourceLayers.includes('*.cu') || sourceLayers.includes(copperLayer)
        if (!hasCopper) return undefined

        return !(
            sourceLayers.includes('*.mask') || sourceLayers.includes(maskLayer)
        )
    }

    /**
     * Returns an explicit solder-mask margin in millimeters.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @returns {number | undefined}
     */
    static solderMaskMargin(pad) {
        const direct = Number(pad.soldermask_margin ?? pad.solder_mask_margin)
        if (Number.isFinite(direct)) return round(direct)
        if (pad.solderMaskExpansionMode !== 1) return undefined

        const expansion = Number(pad.solderMaskExpansion)
        return Number.isFinite(expansion) ? round(expansion / MILS_PER_MM) : 0
    }

    /**
     * Lists the faces of a pad as its fields name them, beginning with the one
     * on a layer. Fields of the other ones stand in for missing ones.
     * @param {string} layer Canonical copper layer.
     * @returns {string[]}
     */
    static #faces(layer) {
        if (layer === 'bottom') return ['Bottom', 'Top']
        return layer.startsWith('inner')
            ? ['Mid', 'Top', 'Bottom']
            : ['Top', 'Bottom']
    }

    /**
     * Maps a normalized renderer pad shape code back to its name.
     * @param {unknown} value Shape code.
     * @returns {string}
     */
    static #shapeNameFromCode(value) {
        const code = Number(value)
        if (code === 1) return 'circle'
        if (code === 2) return 'oval'
        if (code === 3) return 'trapezoid'
        if (code === 4) return 'roundrect'
        if (code === 9) return 'custom'
        return code === 0 ? 'rect' : ''
    }

    /**
     * Returns the first finite numeric candidate, or zero.
     * @param {unknown[]} candidates Candidate values.
     * @returns {number}
     */
    static #firstFinite(candidates) {
        for (const candidate of candidates) {
            if (
                candidate === undefined ||
                candidate === null ||
                candidate === ''
            ) {
                continue
            }
            const numeric = Number(candidate)
            if (Number.isFinite(numeric)) return numeric
        }
        return 0
    }
}

/**
 * Rounds one canonical millimeter value.
 * @param {number} value Numeric value.
 * @returns {number}
 */
function round(value) {
    return Math.round(value * 1_000_000) / 1_000_000
}
