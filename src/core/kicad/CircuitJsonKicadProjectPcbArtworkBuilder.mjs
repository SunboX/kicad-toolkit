// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbLayers as Layers } from './CircuitJsonKicadProjectPcbLayers.mjs'
import { CircuitJsonKicadProjectPcbRows as PcbRows } from './CircuitJsonKicadProjectPcbRows.mjs'
import { CircuitJsonKicadProjectPcbRowTransform as RowTransform } from './CircuitJsonKicadProjectPcbRowTransform.mjs'
import { CircuitJsonKicadProjectPcbShapeBuilder as ShapeBuilder } from './CircuitJsonKicadProjectPcbShapeBuilder.mjs'
import { CircuitJsonKicadProjectPcbTextBuilder as TextBuilder } from './CircuitJsonKicadProjectPcbTextBuilder.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const ARTWORK_TYPES = new Set([
    'pcb_silkscreen_path',
    'pcb_silkscreen_line',
    'pcb_silkscreen_text',
    'pcb_silkscreen_circle',
    'pcb_silkscreen_rect',
    'pcb_silkscreen_pill',
    'pcb_copper_text',
    'pcb_note_path',
    'pcb_note_line',
    'pcb_note_text',
    'pcb_note_circle',
    'pcb_note_rect',
    'pcb_fabrication_note_path',
    'pcb_fabrication_note_line',
    'pcb_fabrication_note_text',
    'pcb_fabrication_note_circle',
    'pcb_fabrication_note_rect',
    'pcb_courtyard',
    'pcb_courtyard_path',
    'pcb_courtyard_line',
    'pcb_courtyard_circle',
    'pcb_courtyard_rect',
    'pcb_courtyard_pill',
    'pcb_courtyard_outline',
    'pcb_courtyard_polygon'
])

/**
 * Builds KiCad footprint artwork primitives from component-owned PCB rows.
 */
export class CircuitJsonKicadProjectPcbArtworkBuilder {
    /**
     * Builds footprint artwork nodes for one component row.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {Array[]}
     */
    static nodes(context, row) {
        const component = row.pcbComponent || {}
        const fieldTexts = CircuitJsonKicadProjectPcbArtworkBuilder.fieldTexts(
            context,
            row
        )
        const isFieldText = new Set(Object.values(fieldTexts))

        return PcbRows.owned(context, row).flatMap(({ element, index }) =>
            ARTWORK_TYPES.has(element.type) && !isFieldText.has(element)
                ? CircuitJsonKicadProjectPcbArtworkBuilder.#elementNodes(
                      component,
                      element,
                      index
                  )
                : []
        )
    }

    /**
     * Finds the texts that show the reference and the value of a part. KiCad
     * keeps both as fields, which exist once, so any further text with the
     * same words stays a text of its own.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {{ reference?: object, value?: object }}
     */
    static fieldTexts(context, row) {
        const texts = PcbRows.owned(context, row)
            .map(({ element }) => element)
            .filter(
                (element) =>
                    ARTWORK_TYPES.has(element.type) &&
                    element.type.endsWith('_text') &&
                    TextBuilder.footprintPlace(row.pcbComponent || {}, element)
            )
        const statesKind = texts.some((element) => element.source_text_kind)
        const find = (kind, words) =>
            texts.find((element) =>
                statesKind
                    ? Utils.text(element.source_text_kind).toLowerCase() ===
                      kind
                    : words.has(TextBuilder.value(element))
            )
        const reference = find(
            'reference',
            new Set(
                [
                    row.sourceComponent?.name,
                    row.sourceComponent?.reference,
                    row.referenceDesignator,
                    row.reference
                ].filter(Boolean)
            )
        )
        const value = find('value', new Set([row.value].filter(Boolean)))
        return {
            ...(reference ? { reference } : {}),
            ...(value && value !== reference ? { value } : {})
        }
    }

    /**
     * Resolves the KiCad layer of a text.
     * @param {object} component PCB component row.
     * @param {object} element Text element.
     * @returns {string}
     */
    static layer(component, element) {
        return CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
            component,
            element
        )
    }

    /**
     * Builds KiCad nodes for one artwork element.
     * @param {object} component PCB component row.
     * @param {object} element Artwork element.
     * @param {number} index Fallback index.
     * @returns {Array[]}
     */
    static #elementNodes(component, element, index) {
        if (element.type.endsWith('_text')) {
            return [
                CircuitJsonKicadProjectPcbArtworkBuilder.#textNode(
                    component,
                    element,
                    index
                )
            ].filter(Boolean)
        }
        if (element.type.endsWith('_circle')) {
            return [
                CircuitJsonKicadProjectPcbArtworkBuilder.#circleNode(
                    component,
                    element,
                    index
                )
            ].filter(Boolean)
        }
        if (/_(?:rect|pill)$/u.test(element.type)) {
            return [
                ShapeBuilder.roundedNode(
                    element,
                    CircuitJsonKicadProjectPcbArtworkBuilder.#shapeOptions(
                        component,
                        element,
                        index
                    )
                ) ||
                    CircuitJsonKicadProjectPcbArtworkBuilder.#rectNode(
                        component,
                        element,
                        index
                    )
            ].filter(Boolean)
        }
        if (element.type === 'pcb_courtyard') {
            return CircuitJsonKicadProjectPcbArtworkBuilder.#genericShapeNodes(
                component,
                element,
                index
            )
        }
        const shape = ShapeBuilder.node(
            element,
            CircuitJsonKicadProjectPcbArtworkBuilder.#shapeOptions(
                component,
                element,
                index
            )
        )
        if (shape) return [shape]
        if (
            /_(?:outline|polygon)$/u.test(element.type) &&
            CircuitJsonKicadProjectPcbArtworkBuilder.#points(element).length >=
                3
        ) {
            return [
                CircuitJsonKicadProjectPcbArtworkBuilder.#polyNode(
                    component,
                    element,
                    index
                )
            ]
        }
        return CircuitJsonKicadProjectPcbArtworkBuilder.#lineNodes(
            component,
            element,
            index
        )
    }

    /**
     * Tells the shape builder how one element lies in its footprint.
     * @param {object} component PCB component row.
     * @param {object} element Artwork element.
     * @param {number} index Fallback index.
     * @returns {{ prefix: 'fp', place: (point: { x: number, y: number }) => { x: number, y: number }, tail: Array[] }}
     */
    static #shapeOptions(component, element, index) {
        return {
            prefix: 'fp',
            place: (point) => PcbRows.localPoint(component, point),
            tail: [
                CircuitJsonKicadProjectPcbArtworkBuilder.#strokeNode(element),
                [
                    'layer',
                    CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
                        component,
                        element
                    )
                ],
                [
                    'uuid',
                    Utils.uuid(
                        'art:shape:' +
                            CircuitJsonKicadProjectPcbArtworkBuilder.#elementId(
                                element,
                                index
                            )
                    )
                ]
            ]
        }
    }

    /**
     * Builds KiCad nodes for a generic shape-bearing artwork element.
     * @param {object} component PCB component row.
     * @param {object} element Artwork element.
     * @param {number} index Fallback index.
     * @returns {Array[]}
     */
    static #genericShapeNodes(component, element, index) {
        const shape = Utils.text(element.shape).toLowerCase()
        const points = CircuitJsonKicadProjectPcbArtworkBuilder.#points(element)
        if (
            shape === 'circle' ||
            element.radius !== undefined ||
            element.diameter !== undefined
        ) {
            return [
                CircuitJsonKicadProjectPcbArtworkBuilder.#circleNode(
                    component,
                    element,
                    index
                )
            ].filter(Boolean)
        }
        if (
            shape === 'rect' ||
            (element.width !== undefined && element.height !== undefined)
        ) {
            return [
                CircuitJsonKicadProjectPcbArtworkBuilder.#rectNode(
                    component,
                    element,
                    index
                )
            ].filter(Boolean)
        }
        if (points.length >= 3) {
            return [
                CircuitJsonKicadProjectPcbArtworkBuilder.#polyNode(
                    component,
                    element,
                    index
                )
            ].filter(Boolean)
        }
        return CircuitJsonKicadProjectPcbArtworkBuilder.#lineNodes(
            component,
            element,
            index
        )
    }

    /**
     * Builds one footprint text node.
     * @param {object} component PCB component row.
     * @param {object} element Text element.
     * @param {number} index Fallback index.
     * @returns {Array | null}
     */
    static #textNode(component, element, index) {
        const at = TextBuilder.footprintPlace(component, element)
        const text = TextBuilder.value(element)
        if (!at || !text) return null

        return [
            'fp_text',
            'user',
            text,
            ['at', at.x, at.y, at.rotation],
            ...(TextBuilder.isUnlocked(element) ? [['unlocked', 'yes']] : []),
            TextBuilder.layerNode(
                element,
                CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
                    component,
                    element
                )
            ),
            [
                'uuid',
                Utils.uuid(
                    'art:text:' +
                        CircuitJsonKicadProjectPcbArtworkBuilder.#elementId(
                            element,
                            index
                        )
                )
            ],
            TextBuilder.effectsNode(element)
        ]
    }

    /**
     * Builds one footprint rectangle node. A rectangle that does not follow
     * the axes of its footprint is drawn by its corners.
     * @param {object} component PCB component row.
     * @param {object} element Rectangle element.
     * @param {number} index Fallback index.
     * @returns {Array | null}
     */
    static #rectNode(component, element, index) {
        const center = Utils.point(element.center || element)
        if (!center) return null
        const corners = CircuitJsonKicadProjectPcbArtworkBuilder.#rectCorners(
            element,
            center
        ).map((point) => PcbRows.localPoint(component, point))
        const [first, second, opposite] = corners
        const isUpright = isSame(first.x, second.x) || isSame(first.y, second.y)

        return [
            ...(isUpright
                ? [
                      'fp_rect',
                      [
                          'start',
                          Math.min(first.x, opposite.x),
                          Math.min(first.y, opposite.y)
                      ],
                      [
                          'end',
                          Math.max(first.x, opposite.x),
                          Math.max(first.y, opposite.y)
                      ]
                  ]
                : [
                      'fp_poly',
                      [
                          'pts',
                          ...corners.map((point) => ['xy', point.x, point.y])
                      ]
                  ]),
            CircuitJsonKicadProjectPcbArtworkBuilder.#strokeNode(element),
            ShapeBuilder.fillNode(element),
            [
                'layer',
                CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
                    component,
                    element
                )
            ],
            [
                'uuid',
                Utils.uuid(
                    'art:rect:' +
                        CircuitJsonKicadProjectPcbArtworkBuilder.#elementId(
                            element,
                            index
                        )
                )
            ]
        ]
    }

    /**
     * Resolves the corners of a rectangle on the board.
     * @param {object} element Rectangle element.
     * @param {{ x: number, y: number }} center Rectangle center.
     * @returns {{ x: number, y: number }[]}
     */
    static #rectCorners(element, center) {
        const x = Utils.number(element.width, 1) / 2
        const y = Utils.number(element.height, 1) / 2
        const turn = new RowTransform({
            turn: Utils.number(element.ccw_rotation ?? element.rotation, 0)
        })
        return [
            [-x, -y],
            [x, -y],
            [x, y],
            [-x, y]
        ].map((corner) => {
            const vector = turn.vector(...corner)
            return { x: center.x + vector.x, y: center.y + vector.y }
        })
    }

    /**
     * Builds footprint line nodes for a path or line element.
     * @param {object} component PCB component row.
     * @param {object} element Path or line element.
     * @param {number} index Fallback index.
     * @returns {Array[]}
     */
    static #lineNodes(component, element, index) {
        const points = CircuitJsonKicadProjectPcbArtworkBuilder.#points(element)
        const linePoints = points.length
            ? points
            : CircuitJsonKicadProjectPcbArtworkBuilder.#linePoints(element)
        return linePoints
            .slice(0, -1)
            .map((point, pointIndex) =>
                CircuitJsonKicadProjectPcbArtworkBuilder.#lineNode(
                    component,
                    element,
                    point,
                    linePoints[pointIndex + 1],
                    index,
                    pointIndex
                )
            )
            .filter(Boolean)
    }

    /**
     * Builds one footprint line node.
     * @param {object} component PCB component row.
     * @param {object} element Line element.
     * @param {{ x: number, y: number }} start Start point.
     * @param {{ x: number, y: number }} end End point.
     * @param {number} index Fallback index.
     * @param {number} pointIndex Segment index.
     * @returns {Array}
     */
    static #lineNode(component, element, start, end, index, pointIndex) {
        const localStart = PcbRows.localPoint(component, start)
        const localEnd = PcbRows.localPoint(component, end)

        return [
            'fp_line',
            ['start', localStart.x, localStart.y],
            ['end', localEnd.x, localEnd.y],
            CircuitJsonKicadProjectPcbArtworkBuilder.#strokeNode(element),
            [
                'layer',
                CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
                    component,
                    element
                )
            ],
            [
                'uuid',
                Utils.uuid(
                    'art:line:' +
                        CircuitJsonKicadProjectPcbArtworkBuilder.#elementId(
                            element,
                            index
                        ) +
                        ':' +
                        pointIndex
                )
            ]
        ]
    }

    /**
     * Builds one footprint circle node.
     * @param {object} component PCB component row.
     * @param {object} element Circle element.
     * @param {number} index Fallback index.
     * @returns {Array | null}
     */
    static #circleNode(component, element, index) {
        const center = Utils.point(element.center || element)
        if (!center) return null
        const radius = Utils.number(
            element.radius,
            Utils.number(element.diameter, 1) / 2
        )
        const localCenter = PcbRows.localPoint(component, center)

        return [
            'fp_circle',
            ['center', localCenter.x, localCenter.y],
            ['end', Utils.round(localCenter.x + radius), localCenter.y],
            CircuitJsonKicadProjectPcbArtworkBuilder.#strokeNode(element),
            ShapeBuilder.fillNode(element),
            [
                'layer',
                CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
                    component,
                    element
                )
            ],
            [
                'uuid',
                Utils.uuid(
                    'art:circle:' +
                        CircuitJsonKicadProjectPcbArtworkBuilder.#elementId(
                            element,
                            index
                        )
                )
            ]
        ]
    }

    /**
     * Builds one footprint polygon node.
     * @param {object} component PCB component row.
     * @param {object} element Polygon element.
     * @param {number} index Fallback index.
     * @returns {Array | null}
     */
    static #polyNode(component, element, index) {
        const points = CircuitJsonKicadProjectPcbArtworkBuilder.#points(element)
        if (points.length < 3) return null

        return [
            'fp_poly',
            [
                'pts',
                ...points.map((point) => {
                    const localPoint = PcbRows.localPoint(component, point)
                    return ['xy', localPoint.x, localPoint.y]
                })
            ],
            CircuitJsonKicadProjectPcbArtworkBuilder.#strokeNode(element),
            ShapeBuilder.fillNode(element),
            [
                'layer',
                CircuitJsonKicadProjectPcbArtworkBuilder.#layer(
                    component,
                    element
                )
            ],
            [
                'uuid',
                Utils.uuid(
                    'art:poly:' +
                        CircuitJsonKicadProjectPcbArtworkBuilder.#elementId(
                            element,
                            index
                        )
                )
            ]
        ]
    }

    /**
     * Builds the shared stroke node for footprint artwork.
     * @param {object} element Artwork element.
     * @returns {Array}
     */
    static #strokeNode(element) {
        const lineWidth =
            element.type?.endsWith('_line') || element.type?.endsWith('_path')
                ? element.width
                : undefined
        return [
            'stroke',
            [
                'width',
                Utils.number(
                    ShapeBuilder.strokeOfFill(element) ??
                        element.stroke_width ??
                        element.line_width ??
                        element.strokeWidth ??
                        element.thickness ??
                        lineWidth,
                    0.15
                )
            ],
            ['type', 'solid']
        ]
    }

    /**
     * Resolves artwork points from common point-list fields.
     * @param {object} element Artwork element.
     * @returns {{ x: number, y: number }[]}
     */
    static #points(element) {
        const candidates =
            (Array.isArray(element.route) && element.route) ||
            (Array.isArray(element.points) && element.points) ||
            (Array.isArray(element.outline) && element.outline) ||
            (Array.isArray(element.vertices) && element.vertices) ||
            []
        return candidates.map((point) => Utils.point(point)).filter(Boolean)
    }

    /**
     * Resolves explicit start/end points for simple line elements.
     * @param {object} element Artwork element.
     * @returns {{ x: number, y: number }[]}
     */
    static #linePoints(element) {
        return [
            Utils.point({
                x: element.x1 ?? element.start?.x,
                y: element.y1 ?? element.start?.y
            }),
            Utils.point({
                x: element.x2 ?? element.end?.x,
                y: element.y2 ?? element.end?.y
            })
        ].filter(Boolean)
    }

    /**
     * Resolves a KiCad footprint layer for an artwork element.
     * @param {object} component PCB component row.
     * @param {object} element Artwork element.
     * @returns {string}
     */
    static #layer(component, element) {
        const stated = Layers.stated(element)
        if (stated) return stated
        const place = element.layer || element.side || component.layer
        const side = Utils.side(place) === 'bottom' ? 'B' : 'F'
        const type = Utils.text(element.type).toLowerCase()
        if (type.includes('copper')) return Layers.copper(place)
        if (type.includes('courtyard')) return side + '.CrtYd'
        if (type.includes('silkscreen')) return side + '.SilkS'
        return side + '.Fab'
    }

    /**
     * Resolves a stable artwork element identifier.
     * @param {object} element Artwork element.
     * @param {number} index Fallback index.
     * @returns {string}
     */
    static #elementId(element, index) {
        return (
            Utils.text(
                element.pcb_silkscreen_path_id ||
                    element.pcb_silkscreen_line_id ||
                    element.pcb_silkscreen_text_id ||
                    element.pcb_silkscreen_circle_id ||
                    element.pcb_silkscreen_rect_id ||
                    element.pcb_silkscreen_pill_id ||
                    element.pcb_copper_text_id ||
                    element.pcb_note_path_id ||
                    element.pcb_note_line_id ||
                    element.pcb_note_text_id ||
                    element.pcb_note_circle_id ||
                    element.pcb_note_rect_id ||
                    element.pcb_fabrication_note_path_id ||
                    element.pcb_fabrication_note_line_id ||
                    element.pcb_fabrication_note_text_id ||
                    element.pcb_fabrication_note_circle_id ||
                    element.pcb_fabrication_note_rect_id ||
                    element.pcb_courtyard_path_id ||
                    element.pcb_courtyard_id ||
                    element.pcb_courtyard_line_id ||
                    element.pcb_courtyard_circle_id ||
                    element.pcb_courtyard_rect_id ||
                    element.pcb_courtyard_pill_id ||
                    element.pcb_courtyard_outline_id ||
                    element.id ||
                    element.name
            ) || element.type + '_' + (index + 1)
        )
    }
}

/**
 * Returns whether two coordinates name the same line.
 * @param {number} left First coordinate.
 * @param {number} right Second coordinate.
 * @returns {boolean}
 */
function isSame(left, right) {
    return Math.abs(left - right) < 0.0001
}
