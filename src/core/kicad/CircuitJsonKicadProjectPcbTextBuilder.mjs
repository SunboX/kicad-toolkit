// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectFont as Font } from './CircuitJsonKicadProjectFont.mjs'
import { CircuitJsonKicadProjectPcbRows as PcbRows } from './CircuitJsonKicadProjectPcbRows.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const BOARD_TEXT_TYPES = [
    'pcb_silkscreen_text',
    'pcb_copper_text',
    'pcb_text',
    'pcb_fabrication_note_text',
    'pcb_note_text'
]
const NAMED_SIDES = new Set(['left', 'right', 'top', 'bottom'])

/**
 * Builds KiCad text nodes of boards and footprints from CircuitJSON texts.
 */
export class CircuitJsonKicadProjectPcbTextBuilder {
    /**
     * Builds the texts that belong to the board. Texts of a part belong to its
     * footprint.
     * @param {object} context Export context.
     * @param {(element: object) => string} layer Resolves the KiCad layer.
     * @returns {Array[]}
     */
    static boardNodes(context, layer) {
        return BOARD_TEXT_TYPES.flatMap((type) =>
            context.elements
                .filter(
                    (element) =>
                        element?.type === type &&
                        !Utils.text(element.pcb_component_id) &&
                        !Utils.text(element.source_component_id)
                )
                .map((element, index) =>
                    CircuitJsonKicadProjectPcbTextBuilder.#boardNode(
                        element,
                        index,
                        layer(element)
                    )
                )
                .filter(Boolean)
        )
    }

    /**
     * Resolves the place of a text in the frame of its footprint.
     * @param {object} component PCB component row.
     * @param {object} element Text element.
     * @returns {{ x: number, y: number, rotation: number } | null}
     */
    static footprintPlace(component, element) {
        const point = CircuitJsonKicadProjectPcbTextBuilder.#anchor(element)
        if (!point) return null
        return {
            ...PcbRows.localPoint(component, point),
            rotation: CircuitJsonKicadProjectPcbTextBuilder.#angle(element)
        }
    }

    /**
     * Returns whether KiCad must not keep a text of a footprint upright. The
     * element states it, or the text stands upside down.
     * @param {object} element Text element.
     * @returns {boolean}
     */
    static isUnlocked(element) {
        if (element.is_unlocked === true) return true
        const angle = CircuitJsonKicadProjectPcbTextBuilder.#angle(element)
        const upright = ((angle % 360) + 360) % 360
        return upright > 90 && upright <= 270
    }

    /**
     * Resolves the text of an element.
     * @param {object} element Text element.
     * @returns {string}
     */
    static value(element) {
        return Utils.text(element.text || element.value)
    }

    /**
     * Resolves the look of a text as fields of a KiCad property.
     * @param {object} element Text element.
     * @returns {{ hidden: boolean, font: object, justify?: string[] }}
     */
    static style(element) {
        const justify =
            CircuitJsonKicadProjectPcbTextBuilder.#justification(element)
        const height = Utils.number(
            element.font_height ??
                element.font_size ??
                element.fontSize ??
                element.size ??
                element.height,
            1
        )
        return {
            hidden: element.is_hidden === true,
            // KiCad states the height of its letters before their width.
            font: {
                size: [height, Utils.number(element.font_width, height)],
                thickness: Utils.number(
                    element.stroke_width ?? element.thickness,
                    0.15
                ),
                ...Font.style(element)
            },
            ...(justify.length ? { justify } : {})
        }
    }

    /**
     * Builds the layer node of a text. The letters of a knockout text are
     * holes in a filled frame.
     * @param {object} element Text element.
     * @param {string} layer KiCad layer.
     * @returns {string[]}
     */
    static layerNode(element, layer) {
        return [
            'layer',
            layer,
            ...(CircuitJsonKicadProjectPcbTextBuilder.isKnockout(element)
                ? ['knockout']
                : [])
        ]
    }

    /**
     * Returns whether the letters of a text are holes in a filled frame.
     * @param {object} element Text element.
     * @returns {boolean}
     */
    static isKnockout(element) {
        return element.is_knockout === true
    }

    /**
     * Builds the effects node of a text.
     * @param {object} element Text element.
     * @returns {Array}
     */
    static effectsNode(element) {
        const { hidden, font, justify } =
            CircuitJsonKicadProjectPcbTextBuilder.style(element)
        return [
            'effects',
            Font.node(font),
            ...(justify ? [['justify', ...justify]] : []),
            ...(hidden ? [['hide', 'yes']] : [])
        ]
    }

    /**
     * Builds one text of the board.
     * @param {object} element Text element.
     * @param {number} index Text index.
     * @param {string} layer KiCad layer.
     * @returns {Array | null}
     */
    static #boardNode(element, index, layer) {
        const point = CircuitJsonKicadProjectPcbTextBuilder.#anchor(element)
        if (!point) return null
        return [
            'gr_text',
            CircuitJsonKicadProjectPcbTextBuilder.value(element),
            [
                'at',
                point.x,
                Utils.round(-point.y),
                CircuitJsonKicadProjectPcbTextBuilder.#angle(element)
            ],
            CircuitJsonKicadProjectPcbTextBuilder.layerNode(element, layer),
            CircuitJsonKicadProjectPcbTextBuilder.effectsNode(element),
            [
                'uuid',
                Utils.uuid(
                    'text:' +
                        (element.pcb_text_id ||
                            element.pcb_silkscreen_text_id ||
                            element.pcb_copper_text_id ||
                            element.pcb_fabrication_note_text_id ||
                            element.pcb_note_text_id ||
                            index)
                )
            ]
        ]
    }

    /**
     * Resolves the anchor of a text.
     * @param {object} element Text element.
     * @returns {{ x: number, y: number } | null}
     */
    static #anchor(element) {
        return Utils.point(
            element.anchor_position || element.position || element
        )
    }

    /**
     * Resolves the angle of a text as seen from the top.
     * @param {object} element Text element.
     * @returns {number}
     */
    static #angle(element) {
        return Utils.number(element.ccw_rotation ?? element.rotation, 0)
    }

    /**
     * Resolves the tokens that tell where a text lies beside its anchor, and
     * whether it is mirrored. A text on the bottom is mirrored unless its row
     * states otherwise.
     * @param {object} element Text element.
     * @returns {string[]}
     */
    static #justification(element) {
        const alignment = Utils.text(
            element.source_anchor_alignment || element.anchor_alignment
        ).toLowerCase()
        const isMirrored =
            element.is_mirrored ??
            element.is_mirrored_from_top_view ??
            Utils.side(element.layer) === 'bottom'
        return [
            ...alignment
                .split(/[_\s-]+/u)
                .filter((side) => NAMED_SIDES.has(side))
                .sort(
                    (left, right) =>
                        Number(/top|bottom/u.test(left)) -
                        Number(/top|bottom/u.test(right))
                ),
            ...(isMirrored ? ['mirror'] : [])
        ]
    }
}
