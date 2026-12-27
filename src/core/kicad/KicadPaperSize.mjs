// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

const DEFAULT_PAPER = 'A4'
const CUSTOM_PAPER = 'USER'
const FRAME_MARGIN = 10
// KiCad's default drawing sheet places a zone every 50 mm and repeats its
// label at most 100 times.
const ZONE_STEP = 50
const MAX_ZONES = 100

// Sizes in millimeters and zone counts of the papers that KiCad names.
const PAPERS = new Map([
    ['A5', { width: 210, height: 148, zones: { x: 4, y: 4 } }],
    ['A4', { width: 297, height: 210, zones: { x: 6, y: 4 } }],
    ['A3', { width: 420, height: 297, zones: { x: 8, y: 6 } }],
    ['A2', { width: 594, height: 420, zones: { x: 12, y: 8 } }],
    ['A1', { width: 841, height: 594, zones: { x: 16, y: 12 } }],
    ['A0', { width: 1189, height: 841, zones: { x: 24, y: 16 } }],
    ['A', { width: 279.4, height: 215.9 }],
    ['B', { width: 431.8, height: 279.4 }],
    ['C', { width: 558.8, height: 431.8 }],
    ['D', { width: 863.6, height: 558.8 }],
    ['E', { width: 1117.6, height: 863.6 }],
    ['GERBER', { width: 812.8, height: 812.8 }],
    ['USLETTER', { width: 279.4, height: 215.9 }],
    ['USLEGAL', { width: 355.6, height: 215.9 }],
    ['USLEDGER', { width: 431.8, height: 279.4 }],
    ['LETTER', { width: 279.4, height: 215.9, zones: { x: 6, y: 4 } }],
    ['LEGAL', { width: 355.6, height: 215.9, zones: { x: 8, y: 4 } }]
])

/**
 * Resolves the paper declaration of a KiCad document.
 */
export class KicadPaperSize {
    /**
     * Resolves name, size, and drawing sheet zones of a paper node. A custom
     * paper states its size in the node, a named paper may be turned upright.
     * @param {Array | undefined} node Paper node.
     * @returns {{ name: string, width: number, height: number, xZones: number, yZones: number }}
     */
    static resolve(node) {
        const name = SExpressionTree.textValue(node) || DEFAULT_PAPER
        const key = name.toUpperCase()
        const custom =
            key === CUSTOM_PAPER ? KicadPaperSize.#customSize(node) : null
        const paper = custom || PAPERS.get(key) || PAPERS.get(DEFAULT_PAPER)
        const zones = paper.zones || {
            x: KicadPaperSize.#zoneCount(paper.width),
            y: KicadPaperSize.#zoneCount(paper.height)
        }
        const isPortrait =
            !custom && node?.slice(2).map(String).includes('portrait')

        return isPortrait
            ? {
                  name,
                  width: paper.height,
                  height: paper.width,
                  xZones: zones.y,
                  yZones: zones.x
              }
            : {
                  name,
                  width: paper.width,
                  height: paper.height,
                  xZones: zones.x,
                  yZones: zones.y
              }
    }

    /**
     * Reads the size that a custom paper states.
     * @param {Array} node Paper node.
     * @returns {{ width: number, height: number } | null}
     */
    static #customSize(node) {
        const width = Number(node[2])
        const height = Number(node[3])
        const isValid = [width, height].every(
            (value) => Number.isFinite(value) && value > 0
        )
        return isValid ? { width, height } : null
    }

    /**
     * Counts the zones whose label lies inside the drawing sheet frame.
     * @param {number} length Paper edge in millimeters.
     * @returns {number}
     */
    static #zoneCount(length) {
        const frameLength = length - 2 * FRAME_MARGIN
        const count = Math.floor((frameLength - ZONE_STEP / 2) / ZONE_STEP) + 1
        return Math.min(Math.max(count, 1), MAX_ZONES)
    }
}

Object.freeze(KicadPaperSize.prototype)
Object.freeze(KicadPaperSize)
