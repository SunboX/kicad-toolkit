// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadLayerResolver } from '../core/kicad/KicadLayerResolver.mjs'
import { KicadSvgUtils } from './KicadSvgUtils.mjs'

/**
 * Marks the objects that a page fades or hides together: everything that
 * belongs to the parts on one side of the board, and everything on the layers
 * that serve one purpose.
 */
export class PcbSvgObjectMarks {
    /**
     * Lists the marks of one object. Only its outermost element takes them: a
     * page that fades every marked element would fade the inner ones twice.
     * Copper goes without a role, and so do pads and vias, which reach through
     * several layers.
     * @param {{ footprintId?: string, ownerId?: string, layer?: string }} primitive Primitive.
     * @param {{ componentsById: Map<string, object>, layersByKey: Map<string, { role: string }> }} context Context of `PcbSvgSemanticMetadata.buildContext()`.
     * @returns {{ 'data-component-side'?: 'top' | 'bottom', 'data-layer-role'?: string }}
     */
    static of(primitive, context) {
        const component = context.componentsById.get(
            primitive?.footprintId || primitive?.ownerId
        )
        const role = context.layersByKey.get(primitive?.layer)?.role

        return {
            'data-component-side': PcbSvgObjectMarks.#side(component),
            'data-layer-role': role === 'copper' ? undefined : role
        }
    }

    /**
     * Writes the marks of one object.
     * @param {object} primitive Primitive.
     * @param {object} context Context of `PcbSvgSemanticMetadata.buildContext()`.
     * @returns {string}
     */
    static attributes(primitive, context) {
        return KicadSvgUtils.renderAttributes(
            PcbSvgObjectMarks.of(primitive, context)
        )
    }

    /**
     * Resolves the side of the board that a part lies on.
     * @param {{ side?: string, layer?: string } | undefined} component Part.
     * @returns {'top' | 'bottom' | undefined} Side, undefined without a part.
     */
    static #side(component) {
        if (!component) return undefined
        const side =
            component.side || KicadLayerResolver.sideFromLayer(component.layer)
        if (side === 'front') return 'top'
        return side === 'back' ? 'bottom' : undefined
    }
}

Object.freeze(PcbSvgObjectMarks.prototype)
Object.freeze(PcbSvgObjectMarks)
