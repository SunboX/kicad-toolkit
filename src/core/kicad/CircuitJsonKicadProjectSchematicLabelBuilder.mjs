// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicPowerSymbols as PowerSymbols } from './CircuitJsonKicadProjectSchematicPowerSymbols.mjs'
import { CircuitJsonKicadProjectSchematicSegment as Segment } from './CircuitJsonKicadProjectSchematicSegment.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const DEFAULT_TEXT_SIZE = 1.27
const NODE_NAMES = Object.freeze({
    local: 'label',
    hierarchical: 'hierarchical_label',
    global: 'global_label'
})
// Angle and alignment of a label that extends in a direction from its point.
const ORIENTATIONS = Object.freeze({
    right: { rotation: 0, justify: 'left' },
    up: { rotation: 90, justify: 'left' },
    left: { rotation: 180, justify: 'right' },
    down: { rotation: 270, justify: 'right' }
})
const OPPOSITES = Object.freeze({
    left: 'right',
    right: 'left',
    up: 'down',
    down: 'up'
})
// The anchor side is the edge of the label that is attached to the net.
const AWAY_FROM_ANCHOR = Object.freeze({
    left: 'right',
    right: 'left',
    top: 'down',
    bottom: 'up'
})
const FACING = Object.freeze({
    left: 'left',
    right: 'right',
    up: 'up',
    top: 'up',
    down: 'down',
    bottom: 'down'
})

/**
 * Builds KiCad schematic net-label nodes from CircuitJSON label rows.
 */
export class CircuitJsonKicadProjectSchematicLabelBuilder {
    /**
     * Builds the labels of a sheet. A label with a symbol, or one beside its
     * net, becomes a power symbol, because a KiCad label only names what it
     * touches.
     * @param {object} context Export context.
     * @param {{ element: object, text: string, symbolName: string, shapes: object[], point: { x: number, y: number }, connection: { x: number, y: number } | null, taken: string[] }[]} labels Labels with their symbols and the points they connect.
     * @returns {{ nodes: Array[], powerSymbols: object[], drawn: Set<object> }} Nodes, power symbols, and the rows that draw these.
     */
    static build(context, labels) {
        const nodes = []
        const powerSymbols = []
        const drawn = new Set()
        for (const [index, label] of labels.entries()) {
            const { element, point, connection, symbolName, shapes } = label
            const direction =
                CircuitJsonKicadProjectSchematicLabelBuilder.#direction(
                    context,
                    label
                )
            const id = element.schematic_net_label_id || index
            const isBeside =
                connection !== null &&
                Segment.pointKey(connection) !== Segment.pointKey(point)
            if (symbolName || shapes.length || isBeside) {
                powerSymbols.push(
                    PowerSymbols.ofLabel(label, direction, 'power-label:' + id)
                )
                for (const shape of shapes) drawn.add(shape)
                continue
            }
            nodes.push(
                CircuitJsonKicadProjectSchematicLabelBuilder.#labelNode(
                    context,
                    label,
                    ORIENTATIONS[direction],
                    id
                )
            )
        }
        return { nodes, powerSymbols, drawn }
    }

    /**
     * Builds one KiCad label node.
     * @param {object} context Export context.
     * @param {object} label Label with its place.
     * @param {{ rotation: number, justify: string }} orientation Angle and alignment.
     * @param {string | number} id Id of the label.
     * @returns {Array}
     */
    static #labelNode(context, { element, text, point }, orientation, id) {
        const nodeName =
            NODE_NAMES[
                CircuitJsonKicadProjectSchematicLabelBuilder.#labelKind(element)
            ]
        const isLocal = nodeName === NODE_NAMES.local
        const size =
            SchematicTransform.forContext(context).length(
                element.font_size ?? element.size
            ) || DEFAULT_TEXT_SIZE
        return [
            nodeName,
            text,
            ...(isLocal
                ? []
                : [
                      [
                          'shape',
                          Utils.text(
                              element.shape || element.label_shape,
                              'input'
                          )
                      ]
                  ]),
            [
                'at',
                point.x,
                point.y,
                CircuitJsonKicadProjectSchematicLabelBuilder.#statedRotation(
                    element
                ) ?? orientation.rotation
            ],
            [
                'effects',
                ['font', ['size', size, size], ['thickness', 0.15]],
                [
                    'justify',
                    CircuitJsonKicadProjectSchematicLabelBuilder.#statedJustify(
                        element
                    ) || orientation.justify,
                    // A local label is no box around its name, so the name
                    // stands above the wire.
                    ...(isLocal ? ['bottom'] : [])
                ]
            ],
            ['uuid', Utils.uuid(nodeName + ':' + id)]
        ]
    }

    /**
     * Resolves the direction in which a label extends from its point.
     * @param {object} context Export context.
     * @param {object} label Label with its place and the directions taken there.
     * @returns {'left' | 'right' | 'up' | 'down'}
     */
    static #direction(context, { element, point, taken }) {
        const facing =
            FACING[
                Utils.text(
                    element.facing_direction || element.facingDirection
                ).toLowerCase()
            ]
        if (facing) return facing

        const anchor = Utils.point(element.anchor_position)
        const middle = Utils.point(element.center)
        if (anchor && middle && Segment.distance(anchor, middle) > 0) {
            return Segment.direction(
                point,
                SchematicTransform.forContext(context).pagePoint(middle)
            )
        }
        if (taken.length) {
            return (
                [
                    ...taken.map((direction) => OPPOSITES[direction]),
                    'up',
                    'down',
                    'right',
                    'left'
                ].find((direction) => !taken.includes(direction)) || 'right'
            )
        }
        const side = Utils.text(
            element.anchor_side || element.anchorSide
        ).toLowerCase()
        return AWAY_FROM_ANCHOR[side] || 'right'
    }

    /**
     * Resolves the KiCad label family.
     * @param {object} element Label element.
     * @returns {'global' | 'hierarchical' | 'local'}
     */
    static #labelKind(element) {
        if (element.is_global === false || element.isGlobal === false) {
            return 'local'
        }
        if (
            element.is_hierarchical === true ||
            element.isHierarchical === true
        ) {
            return 'hierarchical'
        }
        const kind = Utils.text(
            element.label_type ||
                element.labelType ||
                element.label_kind ||
                element.labelKind ||
                element.net_label_type ||
                element.netLabelType ||
                element.scope
        ).toLowerCase()
        if (['local', 'label'].includes(kind)) return 'local'
        if (['hierarchical', 'hierarchy', 'sheet'].includes(kind)) {
            return 'hierarchical'
        }
        return 'global'
    }

    /**
     * Returns the rotation that a label states.
     * @param {object} element Label element.
     * @returns {number | undefined}
     */
    static #statedRotation(element) {
        const stated = [
            element.rotation,
            element.schRotation,
            element.sch_rotation,
            element.labelRotation,
            element.label_rotation
        ].find((candidate) => Number.isFinite(Number(candidate ?? NaN)))
        return stated === undefined ? undefined : Utils.round(Number(stated))
    }

    /**
     * Returns the alignment that a label states.
     * @param {object} element Label element.
     * @returns {string}
     */
    static #statedJustify(element) {
        const justify = Utils.text(
            element.justify ||
                element.horizontal_justify ||
                element.horizontalJustify ||
                element.h_align ||
                element.hAlign
        ).toLowerCase()
        return ['left', 'right', 'center'].includes(justify) ? justify : ''
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicLabelBuilder.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicLabelBuilder)
