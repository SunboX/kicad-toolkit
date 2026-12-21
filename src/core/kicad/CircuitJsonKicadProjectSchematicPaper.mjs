// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const PAPERS = [
    { name: 'A4', width: 297, height: 210 },
    { name: 'A3', width: 420, height: 297 },
    { name: 'A2', width: 594, height: 420 },
    { name: 'A1', width: 841, height: 594 },
    { name: 'A0', width: 1189, height: 841 }
]
const MARGIN = 20

/**
 * Selects the paper of a KiCad sheet.
 */
export class CircuitJsonKicadProjectSchematicPaper {
    /**
     * Selects the smallest paper that holds a sheet. A document may state how
     * large its sheet is. Otherwise the content decides: it keeps its place on
     * the sheet, unless it is centered or lies partly outside.
     * @param {object[]} elements CircuitJSON rows.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number } | null} content Bounds of the content in page coordinates.
     * @param {{ scale: number, isCentered: boolean }} options Scale of the rows and whether the content is centered.
     * @returns {{ name: string, width: number, height: number }}
     */
    static select(elements, content, { scale, isCentered }) {
        const stated = isCentered
            ? null
            : CircuitJsonKicadProjectSchematicPaper.#statedSize(elements, scale)
        if (stated) return CircuitJsonKicadProjectSchematicPaper.#fit(stated)
        if (!content) return PAPERS[0]

        const isInPlace = !isCentered && content.minX >= 0 && content.minY >= 0
        return CircuitJsonKicadProjectSchematicPaper.#fit(
            isInPlace
                ? { width: content.maxX, height: content.maxY }
                : {
                      width: content.maxX - content.minX + 2 * MARGIN,
                      height: content.maxY - content.minY + 2 * MARGIN
                  }
        )
    }

    /**
     * Builds the paper node of a sheet.
     * @param {{ name: string, width: number, height: number }} paper Selected paper.
     * @returns {Array}
     */
    static node({ name, width, height }) {
        if (name === 'User') return ['paper', name, width, height]
        return ['paper', name, ...(width < height ? ['portrait'] : [])]
    }

    /**
     * Returns the smallest paper for a size.
     * @param {{ width: number, height: number }} size Size in millimeters.
     * @returns {{ name: string, width: number, height: number }}
     */
    static #fit({ width, height }) {
        const paper = PAPERS.find(
            (entry) => width <= entry.width && height <= entry.height
        )
        const upright = PAPERS.find(
            (entry) => width <= entry.height && height <= entry.width
        )
        if (upright && (!paper || upright.width < paper.width)) {
            return {
                name: upright.name,
                width: upright.height,
                height: upright.width
            }
        }
        return (
            paper || {
                name: 'User',
                width: Math.ceil(width),
                height: Math.ceil(height)
            }
        )
    }

    /**
     * Reads the size of the only sheet of a document.
     * @param {object[]} elements CircuitJSON rows.
     * @param {number} scale Scale of the rows.
     * @returns {{ width: number, height: number } | null}
     */
    static #statedSize(elements, scale) {
        const sheets = elements.filter(
            (element) => element?.type === 'schematic_sheet'
        )
        if (sheets.length !== 1) return null
        const width = Utils.number(sheets[0].width, 0) * scale
        const height = Utils.number(sheets[0].height, 0) * scale
        return width > 0 && height > 0 ? { width, height } : null
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicPaper.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicPaper)
