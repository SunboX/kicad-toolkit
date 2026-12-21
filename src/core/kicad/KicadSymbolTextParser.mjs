// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadHideFlag } from './KicadHideFlag.mjs'
import { KicadSchematicStyleParser } from './KicadSchematicStyleParser.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const DEFAULT_SIZE = 1.27
// KiCad draws bold glyphs with a pen of a fifth of their width, and it limits
// every pen to a quarter of the glyph.
const BOLD_PEN_RATIO = 1 / 5
const WIDEST_PEN_RATIO = 1 / 4
const BOX_MARGIN_RATIO = 0.8

/**
 * Reads the texts and the text boxes that belong to the drawing of a library
 * symbol. Fields such as the reference are no part of it.
 */
export class KicadSymbolTextParser {
    /**
     * Reads one text. KiCad stores its angle in tenths of a degree and draws
     * every angle but zero upwards.
     * @param {Array} node Text node of a symbol.
     * @returns {{ type: 'text', value: string, at: { x: number, y: number, rotation: 0 | 90 }, hidden: boolean, fontSize: number, hAlign: string, vAlign: string, font: object, thickness?: number, italic?: boolean, color?: string }}
     */
    static text(node) {
        const at = SExpressionTree.child(node, 'at')
        const content = KicadSymbolTextParser.#content(node)
        return {
            type: 'text',
            ...content,
            hidden: content.hidden || KicadHideFlag.isTextHidden(node),
            at: {
                ...SExpressionTree.vec2(at),
                rotation: KicadSymbolTextParser.#direction(at)
            }
        }
    }

    /**
     * Reads one text box with the corners of its frame. KiCad ignores the hide
     * flag of the text in a box.
     * @param {Array} node Text box node of a symbol.
     * @returns {{ type: 'text_box', value: string, start: { x: number, y: number }, end: { x: number, y: number }, at: { x: number, y: number, rotation: 0 | 90 }, margins: { left: number, top: number, right: number, bottom: number }, hidden: boolean, fontSize: number, hAlign: string, vAlign: string, font: object, thickness?: number, italic?: boolean, color?: string }}
     */
    static textBox(node) {
        const at = SExpressionTree.child(node, ['at', 'start'])
        const start = SExpressionTree.vec2(at)
        const size = SExpressionTree.child(node, 'size')
        const reach = SExpressionTree.vec2(
            size || SExpressionTree.child(node, 'end')
        )
        const content = KicadSymbolTextParser.#content(node)
        return {
            type: 'text_box',
            ...content,
            start,
            end: size
                ? { x: start.x + reach.x, y: start.y + reach.y }
                : { x: reach.x, y: reach.y },
            at: {
                ...start,
                rotation: KicadSymbolTextParser.#direction(at)
            },
            margins: KicadSymbolTextParser.#margins(node, content.fontSize)
        }
    }

    /**
     * Reads the words of a text and how they are set. KiCad shows private texts
     * only in its symbol editor.
     * @param {Array} node Text or text box node.
     * @returns {object}
     */
    static #content(node) {
        const isPrivate = node[1] === 'private' && typeof node[2] === 'string'
        return {
            value: String(node[isPrivate ? 2 : 1] ?? ''),
            hidden: isPrivate,
            ...KicadSymbolTextParser.#style(node)
        }
    }

    /**
     * Reads size, alignment, pen, and color of a text. KiCad stores the height
     * of the glyphs before their width.
     * @param {Array} node Text or text box node.
     * @returns {object}
     */
    static #style(node) {
        const effects = SExpressionTree.child(node, 'effects')
        const fontNode = SExpressionTree.child(effects, 'font')
        const size = SExpressionTree.child(fontNode, 'size')
        const height = SExpressionTree.numberValue(size?.[1], DEFAULT_SIZE)
        const width = SExpressionTree.numberValue(size?.[2], height)
        const bold = KicadSymbolTextParser.#hasFlag(fontNode, 'bold')
        const italic = KicadSymbolTextParser.#hasFlag(fontNode, 'italic')
        const pen =
            SExpressionTree.numberValue(
                SExpressionTree.child(fontNode, 'thickness'),
                0
            ) || (bold ? width * BOLD_PEN_RATIO : 0)
        const justify = (SExpressionTree.child(effects, 'justify') || []).map(
            String
        )
        const align = (sides) =>
            sides.find((side) => justify.includes(side)) || 'center'
        const color = KicadSchematicStyleParser.fontColor(node)
        return {
            fontSize: height,
            hAlign: align(['left', 'right']),
            vAlign: align(['top', 'bottom']),
            font: {
                size: height,
                width,
                height,
                face: SExpressionTree.textValue(
                    SExpressionTree.child(fontNode, 'face')
                ),
                bold,
                italic
            },
            ...(pen > 0
                ? {
                      thickness: Math.min(
                          pen,
                          Math.min(width, height) * WIDEST_PEN_RATIO
                      )
                  }
                : {}),
            ...(italic ? { italic } : {}),
            ...(color ? { color } : {})
        }
    }

    /**
     * Reads the margins between the frame of a box and its text. Files without
     * margins keep the text away by most of its height.
     * @param {Array} node Text box node.
     * @param {number} fontSize Height of the glyphs.
     * @returns {{ left: number, top: number, right: number, bottom: number }}
     */
    static #margins(node, fontSize) {
        const margins = SExpressionTree.child(node, 'margins')
        const [left, top, right, bottom] = [1, 2, 3, 4].map((side) =>
            SExpressionTree.numberValue(
                margins?.[side],
                fontSize * BOX_MARGIN_RATIO
            )
        )
        return { left, top, right, bottom }
    }

    /**
     * Resolves the direction a text reads in: to the right or upwards.
     * @param {Array | undefined} at Node with the place and the angle.
     * @returns {0 | 90}
     */
    static #direction(at) {
        return SExpressionTree.numberValue(at?.[3], 0) ? 90 : 0
    }

    /**
     * Checks a setting of the font. Older files store it as a bare word, newer
     * ones as a node with a value.
     * @param {Array | undefined} node Font node.
     * @param {string} name Name of the setting.
     * @returns {boolean}
     */
    static #hasFlag(node, name) {
        const setting = SExpressionTree.child(node, name)
        return setting
            ? SExpressionTree.textValue(setting, 'yes') !== 'no'
            : (node || []).slice(1).includes(name)
    }
}

Object.freeze(KicadSymbolTextParser.prototype)
Object.freeze(KicadSymbolTextParser)
