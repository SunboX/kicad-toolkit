// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadLayerResolver } from '../core/kicad/KicadLayerResolver.mjs'
import { KicadPcbKeepoutAreas } from '../core/kicad/KicadPcbKeepoutAreas.mjs'
import { KicadSvgUtils } from './KicadSvgUtils.mjs'
import { pathFromContours } from './PcbSvgPathBuilder.mjs'
import { PcbSvgVisibility } from './PcbSvgVisibility.mjs'

/**
 * Renders the keepouts of KiCad boards. They are no copper and nothing to
 * select, so they carry no net, no material, and take no pointer events.
 */
export class PcbSvgKeepoutRenderer {
    /**
     * Renders every keepout that touches the visible side once.
     * @param {object} board Raw KiCad board model.
     * @param {{ side: 'front' | 'back', includeOpposite?: boolean, layerKeys: string[], style: { visible: boolean, fillColor: string, fillOpacity: number, borderColor: string, borderWidth: number | null } }} options Side, whether areas of the other side are drawn too, the layers to draw, and style.
     * @returns {string}
     */
    static render(board, options) {
        if (!options.style.visible) return ''

        const opposite = []
        const visible = []
        for (const [index, area] of KicadPcbKeepoutAreas.of(board).entries()) {
            if (!area.layers.some((key) => options.layerKeys.includes(key))) {
                continue
            }
            const side = KicadLayerResolver.sideFromLayers(area.layers)
            const isVisible = PcbSvgVisibility.isVisibleOnSide(
                { side },
                options.side
            )
            if (!isVisible && options.includeOpposite !== true) continue
            const markup = PcbSvgKeepoutRenderer.#renderArea(
                area,
                index,
                isVisible,
                options.style
            )
            if (isVisible) visible.push(markup)
            else opposite.push(markup)
        }
        return [...opposite, ...visible].join('')
    }

    /**
     * Renders one keepout with its holes. An area on several layers is one
     * element, and hosts that hide layers read all of them from
     * `data-keepout-layers`.
     * @param {{ zone: Record<string, any>, layers: string[] }} area Keepout.
     * @param {number} index Position among the keepouts of the board.
     * @param {boolean} isVisible Whether the area touches the visible side.
     * @param {{ fillColor: string, fillOpacity: number, borderColor: string, borderWidth: number | null }} style Layer style.
     * @returns {string}
     */
    static #renderArea({ zone, layers }, index, isVisible, style) {
        const outline = Array.isArray(zone.points) ? zone.points : []
        if (outline.length < 3) return ''

        const holes = Array.isArray(zone.holes) ? zone.holes : []
        const forbidden = Object.entries(zone.keepoutTargets || {})
            .filter(([, isForbidden]) => isForbidden === true)
            .map(([target]) => target)
        const attributes = {
            class: isVisible
                ? 'pcb-keepout'
                : 'pcb-keepout pcb-keepout--opposite',
            'data-primitive': 'keepout',
            'data-element-key': `pcb-keepout-${index}`,
            'data-keepout-layers': layers.join(' '),
            'data-keepout-forbids': forbidden.join(' '),
            'data-keepout-name': zone.name,
            d: pathFromContours([outline, ...holes]),
            'fill-rule': 'evenodd',
            fill: style.fillColor,
            'fill-opacity': style.fillOpacity,
            stroke: style.borderColor,
            'stroke-width': style.borderWidth ?? 0.1,
            'stroke-dasharray': '0.5 0.3',
            opacity: isVisible ? undefined : 0.45,
            'pointer-events': 'none'
        }
        return `<path ${KicadSvgUtils.renderAttributes(attributes)}/>`
    }
}

Object.freeze(PcbSvgKeepoutRenderer.prototype)
Object.freeze(PcbSvgKeepoutRenderer)
