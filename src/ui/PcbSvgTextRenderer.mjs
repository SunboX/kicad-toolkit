// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadPcbTextTurn } from '../core/kicad/KicadPcbTextTurn.mjs'
import { KicadStrokeFont } from './KicadStrokeFont.mjs'
import { resolveStrokeWidth } from './PcbSvgLayerStyles.mjs'
import {
    componentAttributeList,
    drawingMetadataAttributeList
} from './PcbSvgMetadata.mjs'
import { pathFromPoints } from './PcbSvgPathBuilder.mjs'
import { PcbSvgSemanticMetadata } from './PcbSvgSemanticMetadata.mjs'
import { SvgTextFormat } from './SvgTextFormat.mjs'

const kicadTextLineSpacingRatio = 1.61
const kicadFirstLineHeightRatio = 1.17
const kicadStrokeBaselineFudgeRatio = 0.052

/**
 * Draws the texts of a board with the strokes of KiCad's own font.
 */
export class PcbSvgTextRenderer {
    /**
     * Renders text.
     * @param {object} text
     * @param {Record<string, object>} layerStyles
     * @returns {string}
     */
    static render(text, layerStyles, semanticContext) {
        const style = layerStyles.silkscreen
        if (!style.visible) return ''

        const lines = String(text.value || '').split('\n')
        const lineSpacing = PcbSvgTextRenderer.#lineSpacing(text)
        const strokeWidth = resolveStrokeWidth(
            style,
            PcbSvgTextRenderer.#strokeWidth(text)
        )
        const attrs = [
            'class="pcb-label"',
            ...drawingMetadataAttributeList(text),
            PcbSvgSemanticMetadata.primitiveAttributes(
                text,
                'text',
                semanticContext
            ),
            ...componentAttributeList(text.ownerId),
            `aria-label="${SvgTextFormat.attribute(text.value)}"`,
            'fill="none"',
            `stroke="${style.borderColor}"`,
            `stroke-width="${PcbSvgTextRenderer.#number(strokeWidth)}"`,
            'stroke-linecap="round"',
            'stroke-linejoin="round"',
            `transform="${PcbSvgTextRenderer.#transform(text)}"`
        ].join(' ')

        return `<g ${attrs}>${lines.map((line, index) => PcbSvgTextRenderer.#line(text, line, index, lines.length, lineSpacing)).join('')}</g>`
    }

    /**
     * Renders one KiCad stroke-font text line.
     * @param {object} text
     * @param {string} line
     * @param {number} index
     * @param {number} lineCount
     * @param {number} lineSpacing
     * @returns {string}
     */
    static #line(text, line, index, lineCount, lineSpacing) {
        const sizeX = PcbSvgTextRenderer.#width(text)
        const sizeY = PcbSvgTextRenderer.#height(text)
        const layout = KicadStrokeFont.layoutLine(line, {
            x: 0,
            y: 0,
            sizeX,
            sizeY
        })
        const x = PcbSvgTextRenderer.#lineX(text, layout.width)
        const y = PcbSvgTextRenderer.#lineY(text, index, lineCount, lineSpacing)
        const strokes = layout.strokes.map((stroke) =>
            stroke.map((point) => ({ x: point.x + x, y: point.y + y }))
        )
        const attrs = [
            'class="pcb-label-line"',
            `data-line="${SvgTextFormat.attribute(line)}"`,
            `data-x="${PcbSvgTextRenderer.#number(x)}"`,
            `data-y="${PcbSvgTextRenderer.#number(y)}"`
        ].join(' ')

        return `<g ${attrs}>${PcbSvgTextRenderer.#strokes(strokes)}</g>`
    }

    /**
     * Renders the pen-down strokes of one line as one shape. Strokes that cross
     * each other are no darker there, even in translucent colors.
     * @param {{ x: number, y: number }[][]} strokes
     * @returns {string}
     */
    static #strokes(strokes) {
        if (!strokes.length) return ''

        const d = strokes
            .map((points) => pathFromPoints(points, false))
            .join(' ')
        return `<path class="pcb-label-stroke" d="${d}"/>`
    }

    /**
     * Calculates KiCad-like baseline spacing for multiline text.
     * @param {object} text
     * @returns {number}
     */
    static #lineSpacing(text) {
        return PcbSvgTextRenderer.#height(text) * kicadTextLineSpacingRatio
    }

    /**
     * Resolves KiCad's vertical stroke size for font and baseline metrics.
     * @param {object} text
     * @returns {number}
     */
    static #height(text) {
        return PcbSvgTextRenderer.#size(text.sizeY, text.sizeX)
    }

    /**
     * Resolves KiCad's horizontal stroke size for glyph scaling.
     * @param {object} text
     * @returns {number}
     */
    static #width(text) {
        return PcbSvgTextRenderer.#size(text.sizeX, text.sizeY)
    }

    /**
     * Resolves a KiCad text size without imposing a renderer minimum.
     * @param {number | undefined} primary
     * @param {number | undefined} secondary
     * @returns {number}
     */
    static #size(primary, secondary) {
        const value = Number(primary) || Number(secondary) || 1
        return Math.max(value, 0.001)
    }

    /**
     * Calculates line origin from KiCad horizontal justification.
     * @param {object} text
     * @param {number} lineWidth
     * @returns {number}
     */
    static #lineX(text, lineWidth) {
        const fudge = PcbSvgTextRenderer.#horizontalFudge(text)

        if (text.hAlign === 'left') return text.x + fudge
        if (text.hAlign === 'right') return text.x - lineWidth - fudge
        return text.x - lineWidth / 2
    }

    /**
     * Calculates one line baseline from KiCad vertical justification.
     * @param {object} text
     * @param {number} index
     * @param {number} lineCount
     * @param {number} lineSpacing
     * @returns {number}
     */
    static #lineY(text, index, lineCount, lineSpacing) {
        const height = PcbSvgTextRenderer.#height(text)
        const blockHeight =
            height * kicadFirstLineHeightRatio + lineSpacing * (lineCount - 1)
        let baseline = text.y + height - PcbSvgTextRenderer.#baselineFudge(text)

        if (text.vAlign === 'bottom') {
            baseline -= blockHeight
        } else if (text.vAlign === 'center') {
            baseline -= blockHeight / 2
        }

        return baseline + lineSpacing * index
    }

    /**
     * Mirrors KiCad's small stroke-font baseline adjustment.
     * @param {object} text
     * @returns {number}
     */
    static #baselineFudge(text) {
        return (
            PcbSvgTextRenderer.#strokeWidth(text) *
            kicadStrokeBaselineFudgeRatio
        )
    }

    /**
     * Mirrors KiCad's small stroke-font horizontal adjustment.
     * @param {object} text
     * @returns {number}
     */
    static #horizontalFudge(text) {
        return PcbSvgTextRenderer.#strokeWidth(text) / 1.52
    }

    /**
     * Resolves KiCad text stroke width.
     * @param {object} text
     * @returns {number}
     */
    static #strokeWidth(text) {
        return Math.max(Number(text.thickness) || 0.12, 0.01)
    }

    /**
     * Builds the SVG text transform. A text turns the same way whether it is
     * mirrored or not, on both sides of the board.
     * @param {object} text
     * @returns {string}
     */
    static #transform(text) {
        const angle = -KicadPcbTextTurn.fromTop(text)
        if (!text.mirrored) {
            return `rotate(${PcbSvgTextRenderer.#number(angle)} ${PcbSvgTextRenderer.#number(text.x)} ${PcbSvgTextRenderer.#number(text.y)})`
        }

        return [
            `translate(${PcbSvgTextRenderer.#number(text.x)} ${PcbSvgTextRenderer.#number(text.y)})`,
            `rotate(${PcbSvgTextRenderer.#number(angle)})`,
            'scale(-1 1)',
            `translate(${PcbSvgTextRenderer.#number(-text.x)} ${PcbSvgTextRenderer.#number(-text.y)})`
        ].join(' ')
    }

    /**
     * Formats a number for compact SVG output.
     * @param {number} value
     * @returns {string}
     */
    static #number(value) {
        return SvgTextFormat.number(value, 4)
    }
}
