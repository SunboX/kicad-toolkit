// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

// Size of KiCad texts, in millimeters, when a file states none.
const DEFAULT_SIZE = 1.524
// KiCad derives a pen that a text does not state from the width of its letters,
// and it limits such a pen to a quarter of the letters.
const PEN_RATIO = 1 / 8
const BOLD_PEN_RATIO = 1 / 5
const WIDEST_PEN_RATIO = 1 / 4
const DEFAULT_LINE_SPACING = 1

/**
 * Reads the font of a KiCad text, and tells it in the rows of CircuitJSON.
 */
export class KicadTextFont {
    /**
     * Reads the look of a text on a board. KiCad states the height of its
     * letters before their width.
     * @param {Array | undefined} font Font node.
     * @param {{ scaleX?: number, scaleY?: number }} [transform] Footprint scale.
     * @returns {{ sizeX: number, sizeY: number, thickness: number, isPenDerived?: true, fontFace?: string, isBold?: true, isItalic?: true, lineSpacing?: number }}
     */
    static onBoard(font, { scaleX = 1, scaleY = 1 } = {}) {
        const size = SExpressionTree.child(font, 'size')
        const height = SExpressionTree.numberValue(
            size ? size[1] : DEFAULT_SIZE,
            1
        )
        const sizeX = SExpressionTree.numberValue(size?.[2], height) * scaleX
        const sizeY = height * scaleY
        const style = KicadTextFont.style(font)
        const pen = KicadTextFont.#statedPen(font) * ((scaleX + scaleY) / 2)
        return {
            sizeX,
            sizeY,
            thickness:
                pen ||
                Math.min(
                    sizeX * (style.isBold ? BOLD_PEN_RATIO : PEN_RATIO),
                    Math.min(sizeX, sizeY) * WIDEST_PEN_RATIO
                ),
            // KiCad leaves less room beside a text that states no pen.
            ...(pen ? {} : { isPenDerived: true }),
            ...style
        }
    }

    /**
     * Reads what a text on a sheet or in a symbol states about its font beside
     * the size.
     * @param {Array | undefined} font Font node.
     * @param {number} width Width of the letters.
     * @param {number} height Height of the letters.
     * @returns {{ face?: string, bold?: true, italic?: true, thickness?: number }}
     */
    static onSheet(font, width, height) {
        const { fontFace, isBold, isItalic } = KicadTextFont.style(font)
        const thickness = KicadTextFont.penOnSheet(font, width, height)
        return {
            ...(fontFace ? { face: fontFace } : {}),
            ...(isBold ? { bold: true } : {}),
            ...(isItalic ? { italic: true } : {}),
            ...(thickness > 0 ? { thickness } : {})
        }
    }

    /**
     * Reads the pen of a text on a sheet or in a symbol, where every text has
     * the same pen unless it states its own or is bold.
     * @param {Array | undefined} font Font node.
     * @param {number} width Width of the letters.
     * @param {number} height Height of the letters.
     * @returns {number} Width of the pen, 0 for the usual one.
     */
    static penOnSheet(font, width, height) {
        const pen =
            KicadTextFont.#statedPen(font) ||
            (KicadTextFont.hasFlag(font, 'bold') ? width * BOLD_PEN_RATIO : 0)
        return Math.min(pen, Math.min(width, height) * WIDEST_PEN_RATIO)
    }

    /**
     * Reads what a font states beside its size and its pen. A text without a
     * face takes the stroke font of KiCad.
     * @param {Array | undefined} font Font node.
     * @returns {{ fontFace?: string, isBold?: true, isItalic?: true, lineSpacing?: number }}
     */
    static style(font) {
        const fontFace = SExpressionTree.textValue(
            SExpressionTree.child(font, 'face')
        )
        const lineSpacing = SExpressionTree.numberValue(
            SExpressionTree.child(font, 'line_spacing'),
            DEFAULT_LINE_SPACING
        )
        return {
            ...(fontFace ? { fontFace } : {}),
            ...(KicadTextFont.hasFlag(font, 'bold') ? { isBold: true } : {}),
            ...(KicadTextFont.hasFlag(font, 'italic')
                ? { isItalic: true }
                : {}),
            ...(lineSpacing === DEFAULT_LINE_SPACING ? {} : { lineSpacing })
        }
    }

    /**
     * Picks these fields of a text.
     * @param {Record<string, any>} text Parsed text.
     * @returns {{ isPenDerived?: true, fontFace?: string, isBold?: true, isItalic?: true, lineSpacing?: number }}
     */
    static styleOf({ isPenDerived, fontFace, isBold, isItalic, lineSpacing }) {
        return {
            ...(isPenDerived ? { isPenDerived } : {}),
            ...(fontFace ? { fontFace } : {}),
            ...(isBold ? { isBold } : {}),
            ...(isItalic ? { isItalic } : {}),
            ...(lineSpacing ? { lineSpacing } : {})
        }
    }

    /**
     * Tells these fields in a row of CircuitJSON.
     * @param {Record<string, any>} text Parsed text.
     * @returns {{ is_stroke_width_derived?: true, source_font_face?: string, is_bold?: true, is_italic?: true, line_spacing?: number }}
     */
    static row(text) {
        const { isPenDerived, fontFace, isBold, isItalic, lineSpacing } =
            KicadTextFont.styleOf(text)
        return {
            ...(isPenDerived ? { is_stroke_width_derived: true } : {}),
            ...(fontFace ? { source_font_face: fontFace } : {}),
            ...(isBold ? { is_bold: true } : {}),
            ...(isItalic ? { is_italic: true } : {}),
            ...(lineSpacing ? { line_spacing: lineSpacing } : {})
        }
    }

    /**
     * Tells the font of a text on a sheet in a row of CircuitJSON.
     * Letters that are as wide as high state no width.
     * @param {{ font?: Record<string, any>, thickness?: number }} text Parsed text.
     * @returns {{ font_width?: number, source_font_face?: string, is_bold?: true, is_italic?: true, stroke_width?: number }}
     */
    static sheetRow({ font = {}, thickness = font.thickness }) {
        const isOwnWidth = font.width > 0 && font.width !== font.height
        return {
            ...(isOwnWidth ? { font_width: font.width } : {}),
            ...KicadTextFont.row({
                fontFace: font.face,
                isBold: font.bold,
                isItalic: font.italic
            }),
            ...(thickness > 0 ? { stroke_width: thickness } : {})
        }
    }

    /**
     * Checks a setting of the font. Older files store it as a bare word, newer
     * ones as a node with a value.
     * @param {Array | undefined} font Font node.
     * @param {string} name Name of the setting.
     * @returns {boolean}
     */
    static hasFlag(font, name) {
        const setting = SExpressionTree.child(font, name)
        return setting
            ? SExpressionTree.textValue(setting, 'yes') !== 'no'
            : (font || []).slice(1).includes(name)
    }

    /**
     * Reads the pen that a font states.
     * @param {Array | undefined} font Font node.
     * @returns {number} Width of the pen, 0 when KiCad derives it.
     */
    static #statedPen(font) {
        return Math.max(
            SExpressionTree.numberValue(
                SExpressionTree.child(font, 'thickness'),
                0
            ),
            0
        )
    }
}

Object.freeze(KicadTextFont.prototype)
Object.freeze(KicadTextFont)
