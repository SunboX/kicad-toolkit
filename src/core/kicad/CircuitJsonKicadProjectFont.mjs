// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

/**
 * Writes the font of texts and fields on boards, on sheets, and in libraries.
 */
export class CircuitJsonKicadProjectFont {
    /**
     * Reads what a text row states about its font beside size and pen.
     * @param {object} element Text row.
     * @returns {{ isPenDerived?: true, face?: string, bold?: true, italic?: true, lineSpacing?: number }}
     */
    static style(element) {
        const face = Utils.text(element.source_font_face)
        const lineSpacing = Utils.number(element.line_spacing, 0)
        return {
            ...(element.is_stroke_width_derived === true
                ? { isPenDerived: true }
                : {}),
            ...(face ? { face } : {}),
            ...(element.is_bold === true ? { bold: true } : {}),
            ...(element.is_italic === true ? { italic: true } : {}),
            ...(lineSpacing > 0 ? { lineSpacing } : {})
        }
    }

    /**
     * Builds the font node in the order of KiCad, which derives a pen that the
     * node does not state.
     * @param {{ size: number[], thickness?: number, isPenDerived?: boolean, face?: string, bold?: boolean, italic?: boolean, lineSpacing?: number, color?: Array | null }} font Height and width of the letters, pen, and style.
     * @returns {Array}
     */
    static node({
        size,
        thickness,
        isPenDerived,
        face,
        bold,
        italic,
        lineSpacing,
        color
    }) {
        const pen = isPenDerived ? 0 : thickness
        return [
            'font',
            ...(face ? [['face', face]] : []),
            ['size', ...size],
            ...(lineSpacing ? [['line_spacing', lineSpacing]] : []),
            ...(pen > 0 ? [['thickness', pen]] : []),
            ...(bold === true ? [['bold', 'yes']] : []),
            ...(italic === true ? [['italic', 'yes']] : []),
            ...(Array.isArray(color) ? [color] : [])
        ]
    }
}

Object.freeze(CircuitJsonKicadProjectFont.prototype)
Object.freeze(CircuitJsonKicadProjectFont)
