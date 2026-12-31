// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/** Resolves the shared 3D surface color from KiCad's physical layer stack. */
export class KicadSolderMaskColor {
    // KiCad 3D viewer, board_adapter.cpp, g_MaskColors. The viewer's translucent
    // black over a board is charcoal on a surface with no separate mask alpha.
    static #palette = new Map([
        ['green', '#143324'],
        ['light green', '#5BA80C'],
        ['saturated green', '#0D680B'],
        ['red', '#B51315'],
        ['light red', '#D2280E'],
        ['red/orange', '#EF3529'],
        ['blue', '#023BA2'],
        ['light blue 1', '#364F74'],
        ['light blue 2', '#3D5582'],
        ['green/blue', '#154650'],
        ['black', '#242424'],
        ['white', '#F5F5F5'],
        ['purple', '#200235'],
        ['light purple', '#771F5B'],
        ['yellow', '#C2C300']
    ])

    /**
     * Uses the front mask when both faces specify a known color.
     * @param {object} board Parsed KiCad board.
     * @returns {string|undefined} Opaque sRGB in #RRGGBB form, if specified.
     */
    static fromBoard(board) {
        const layers = board?.setup?.stackup?.layers
        if (!Array.isArray(layers)) return undefined

        let back
        for (const layer of layers) {
            const name = String(layer?.name || '').toLowerCase()
            if (name !== 'f.mask' && name !== 'b.mask') continue

            const color = KicadSolderMaskColor.#resolve(layer.color)
            if (!color) continue
            if (name === 'f.mask') return color
            back ??= color
        }
        return back
    }

    /**
     * Reads a palette name or custom RGB(A) value. The scene uses RGB only.
     * @param {unknown} value Color from a stackup layer.
     * @returns {string|undefined}
     */
    static #resolve(value) {
        const token = String(value || '').trim()
        if (/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(token)) {
            return token.slice(0, 7).toUpperCase()
        }
        return KicadSolderMaskColor.#palette.get(token.toLowerCase())
    }
}
