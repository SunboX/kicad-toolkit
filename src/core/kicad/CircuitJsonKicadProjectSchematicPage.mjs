// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds as DistinctIds } from '../circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonKicadProjectSchematicExtent as Extent } from './CircuitJsonKicadProjectSchematicExtent.mjs'
import { CircuitJsonKicadProjectSchematicShapes as Shapes } from './CircuitJsonKicadProjectSchematicShapes.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectSchematicWires as Wires } from './CircuitJsonKicadProjectSchematicWires.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const SECTION_TEXT_PADDING_X = 0.22
const SECTION_TEXT_PADDING_Y = 0.18

/**
 * Builds the drawings and texts of a sheet that belong to no symbol.
 */
export class CircuitJsonKicadProjectSchematicPage {
    /**
     * Builds all shapes, texts, and sections of a sheet.
     * @param {object} context Export context.
     * @param {Set<object>} [drawnElsewhere] Rows that draw a symbol of a label.
     * @returns {Array[]}
     */
    static nodes(context, drawnElsewhere = new Set()) {
        const transform = SchematicTransform.forContext(context)
        const drawnLines = new Set(Wires.drawnLines(context))
        const drawings = context.elements.flatMap((element, index) => {
            if (drawnElsewhere.has(element)) return []
            if (element?.type === 'schematic_section') {
                return CircuitJsonKicadProjectSchematicPage.#section(
                    element,
                    index,
                    transform.isYDown
                )
            }
            const isDrawn =
                element?.type === 'schematic_line'
                    ? drawnLines.has(element)
                    : CircuitJsonKicadProjectSchematicPage.#isOnSheet(element)
            return isDrawn
                ? [
                      {
                          element,
                          seed: CircuitJsonKicadProjectSchematicPage.#seed(
                              element,
                              index
                          )
                      }
                  ]
                : []
        })
        const seeds = DistinctIds.assign(drawings.map(({ seed }) => [seed]))
        return drawings
            .map(({ element }, index) =>
                Shapes.node(element, Shapes.onSheet(transform, seeds[index]))
            )
            .filter(Boolean)
    }

    /**
     * Resolves the bounds of everything on the sheet.
     * @param {object} context Export context.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number } | null}
     */
    static contentBounds(context) {
        return Extent.bounds(
            context.elements.map((element) =>
                element?.type === 'schematic_section'
                    ? CircuitJsonKicadProjectSchematicPage.#sectionBox(element)
                    : element
            )
        )
    }

    /**
     * Tells whether a row draws a shape or a text of the sheet itself.
     * @param {object} element CircuitJSON row.
     * @returns {boolean}
     */
    static #isOnSheet(element) {
        return (
            Shapes.isShape(element) &&
            !Utils.text(element.schematic_component_id) &&
            !Utils.text(element.schematic_symbol_id)
        )
    }

    /**
     * Returns the seed of the unique id of a drawing.
     * @param {object} element Drawing row.
     * @param {number} index Position of the row.
     * @returns {string}
     */
    static #seed(element, index) {
        const id = element[element.type + '_id'] || index
        return element.type === 'schematic_text'
            ? 'schematic-text:' + id
            : 'graphic:' + id
    }

    /**
     * Describes the outline and the heading of a section.
     * @param {object} element Section row.
     * @param {number} index Position of the row.
     * @param {boolean} isYDown Whether `y` counts down in the rows.
     * @returns {{ element: object, seed: string }[]}
     */
    static #section(element, index, isYDown) {
        const box = CircuitJsonKicadProjectSchematicPage.#sectionBox(element)
        if (!box) return []
        const id = element.schematic_section_id || index
        const { center, width, height } = box
        const top = center.y - (isYDown ? height : -height) / 2
        const heading = {
            type: 'schematic_text',
            text: Utils.text(
                element.display_name ||
                    element.displayName ||
                    element.title ||
                    element.name ||
                    element.text
            ),
            position: {
                x: center.x - width / 2 + SECTION_TEXT_PADDING_X,
                y:
                    top +
                    (isYDown ? SECTION_TEXT_PADDING_Y : -SECTION_TEXT_PADDING_Y)
            },
            anchor: 'top_left',
            font_size: element.font_size ?? element.size,
            rotation: element.rotation
        }
        return [
            { element: box, seed: 'section:' + id },
            { element: heading, seed: 'section-text:' + id }
        ]
    }

    /**
     * Describes the outline of a section as a rectangle.
     * @param {object} element Section row.
     * @returns {object | null}
     */
    static #sectionBox(element) {
        const [x1, y1, x2, y2] = [
            element.x1 ?? element.min_x ?? element.minX,
            element.y1 ?? element.min_y ?? element.minY,
            element.x2 ?? element.max_x ?? element.maxX,
            element.y2 ?? element.max_y ?? element.maxY
        ].map((value) => Utils.number(value, NaN))
        const isStated = [x1, y1, x2, y2].every(Number.isFinite)
        const center = isStated
            ? { x: (x1 + x2) / 2, y: (y1 + y2) / 2 }
            : Utils.point(element.center || element.position || element)
        const width = isStated
            ? Math.abs(x2 - x1)
            : Utils.number(element.width, 0)
        const height = isStated
            ? Math.abs(y2 - y1)
            : Utils.number(element.height, 0)
        if (!center || !(width > 0) || !(height > 0)) return null
        return {
            type: 'schematic_rect',
            center,
            width,
            height,
            stroke_width: element.stroke_width,
            color: element.color
        }
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicPage.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicPage)
