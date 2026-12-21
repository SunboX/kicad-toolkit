// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds as DistinctIds } from '../circuit-json/CircuitJsonDistinctIds.mjs'
import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { CircuitJsonKicadProjectSchematicContacts as Contacts } from './CircuitJsonKicadProjectSchematicContacts.mjs'
import { CircuitJsonKicadProjectSchematicInstances as Instances } from './CircuitJsonKicadProjectSchematicInstances.mjs'
import { CircuitJsonKicadProjectSchematicLabelBuilder as LabelBuilder } from './CircuitJsonKicadProjectSchematicLabelBuilder.mjs'
import { CircuitJsonKicadProjectSchematicNets as Nets } from './CircuitJsonKicadProjectSchematicNets.mjs'
import { CircuitJsonKicadProjectSchematicPage as Page } from './CircuitJsonKicadProjectSchematicPage.mjs'
import { CircuitJsonKicadProjectSchematicPaper as Paper } from './CircuitJsonKicadProjectSchematicPaper.mjs'
import { CircuitJsonKicadProjectSchematicParts as Parts } from './CircuitJsonKicadProjectSchematicParts.mjs'
import { CircuitJsonKicadProjectSchematicPlacedSymbols as PlacedSymbols } from './CircuitJsonKicadProjectSchematicPlacedSymbols.mjs'
import { CircuitJsonKicadProjectSchematicPowerSymbols as PowerSymbols } from './CircuitJsonKicadProjectSchematicPowerSymbols.mjs'
import { CircuitJsonKicadProjectSchematicSegment as Segment } from './CircuitJsonKicadProjectSchematicSegment.mjs'
import { CircuitJsonKicadProjectSchematicSymbolBuilder as SymbolBuilder } from './CircuitJsonKicadProjectSchematicSymbolBuilder.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectSchematicWires as Wires } from './CircuitJsonKicadProjectSchematicWires.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const HEADER = [
    ['version', 20240108],
    ['generator', 'ecad_forge']
]

/**
 * Builds KiCad schematic and symbol-library S-expression nodes.
 */
export class CircuitJsonKicadProjectSchematicBuilder {
    /**
     * Builds a schematic file root.
     * @param {object} source Export context.
     * @returns {Array}
     */
    static buildSchematic(source) {
        const { context, paper } =
            CircuitJsonKicadProjectSchematicBuilder.#sheet(source)
        const parts = Parts.list(context)
        const symbols = SymbolBuilder.library(context, parts, (row) =>
            Metadata.embeddedSymbolName(context, row)
        )
        const pins = PlacedSymbols.pins(context, parts)
        const wires = Wires.list(context, pins)
        const { labels, names, junctions } = Contacts.resolve(
            Nets.list(context, wires, pins)
        )
        const {
            nodes: labelNodes,
            powerSymbols,
            drawn
        } = LabelBuilder.build(context, labels)
        const power = PowerSymbols.nodes(
            context,
            [
                ...powerSymbols,
                ...names.map((name, index) =>
                    PowerSymbols.ofName(name, 'net-name:' + index)
                )
            ],
            new Set(symbols.names.values())
        )

        return [
            'kicad_sch',
            ...HEADER,
            ['uuid', Instances.sheetUuid(context)],
            Paper.node(paper),
            ['lib_symbols', ...symbols.nodes, ...power.library],
            ...PlacedSymbols.nodes(context, parts, symbols.names),
            ...power.placed,
            ...CircuitJsonKicadProjectSchematicBuilder.#wireNodes(wires),
            ...labelNodes,
            ...CircuitJsonKicadProjectSchematicBuilder.#junctionNodes(
                context,
                junctions
            ),
            ...CircuitJsonKicadProjectSchematicBuilder.#openPinNodes(
                context,
                pins
            ),
            ...Page.nodes(context, drawn),
            ['sheet_instances', ['path', '/', ['page', '1']]],
            ...PlacedSymbols.instanceListNodes(context, parts),
            ['embedded_fonts', 'no']
        ]
    }

    /**
     * Builds a standalone symbol library root.
     * @param {object} source Export context.
     * @returns {Array}
     */
    static buildSymbolLibrary(source) {
        const context = {
            ...source,
            schematicTransform: SchematicTransform.fromContext(source)
        }
        return [
            'kicad_symbol_lib',
            ...HEADER,
            ...SymbolBuilder.library(
                context,
                Parts.list(
                    context,
                    context.symbolRows || context.componentRows
                ),
                (row) => row.symbolName
            ).nodes
        ]
    }

    /**
     * Selects the paper and adds the way from the rows to its coordinates.
     * @param {object} source Export context.
     * @returns {{ context: object, paper: { name: string, width: number, height: number } }}
     */
    static #sheet(source) {
        const bounds = Page.contentBounds(source)
        const inPlace = SchematicTransform.fromContext(source)
        const isCentered = Boolean(source.schematicCenterOnPage && bounds)
        const paper = Paper.select(
            source.elements,
            bounds && inPlace.pageBounds(bounds),
            {
                scale: SchematicTransform.scaleFromContext(source),
                isCentered
            }
        )
        return {
            paper,
            context: {
                ...source,
                schematicTransform: isCentered
                    ? inPlace.centered(bounds, paper)
                    : inPlace
            }
        }
    }

    /**
     * Builds the wires of a sheet.
     * @param {object[]} wires Wires of the sheet.
     * @returns {Array[]}
     */
    static #wireNodes(wires) {
        const ids = DistinctIds.assign(wires.map(({ id }) => [id]))
        return wires.map((wire, index) =>
            Wires.node({ ...wire, id: ids[index] })
        )
    }

    /**
     * Builds the junctions of a sheet.
     * @param {object} context Export context.
     * @param {{ x: number, y: number }[]} missing Junctions that no row states.
     * @returns {Array[]}
     */
    static #junctionNodes(context, missing) {
        const transform = SchematicTransform.forContext(context)
        const stated = context.elements.flatMap((element, index) => {
            if (element?.type === 'schematic_junction') {
                const id = element.schematic_junction_id || index
                return [{ row: element, id }]
            }
            if (element?.type !== 'schematic_trace') return []
            const id = element.schematic_trace_id || 'schematic_trace_' + index
            return (element.junctions || []).map((row, position) => ({
                row,
                id: id + ':' + position
            }))
        })
        return [
            ...stated.flatMap(({ row, id }) => {
                const point = Utils.point(row)
                if (!point) return []
                return [
                    CircuitJsonKicadProjectSchematicBuilder.#junctionNode(
                        transform.pagePoint(point),
                        id,
                        transform.length(row.diameter)
                    )
                ]
            }),
            ...missing.map((point, index) =>
                CircuitJsonKicadProjectSchematicBuilder.#junctionNode(
                    point,
                    'meeting:' + index,
                    0
                )
            )
        ]
    }

    /**
     * Marks the pins that a document leaves open on purpose. Pins on top of
     * each other share one mark.
     * @param {object} context Export context.
     * @param {{ sourcePortId: string, point: { x: number, y: number } }[]} pins Pins of all placed symbols.
     * @returns {Array[]}
     */
    static #openPinNodes(context, pins) {
        const places = new Map(
            pins
                .filter(
                    ({ sourcePortId }) =>
                        context.sourcePorts.byId.get(sourcePortId)
                            ?.do_not_connect === true
                )
                .map(({ point }) => [Segment.pointKey(point), point])
        )
        return [...places].map(([key, point]) => [
            'no_connect',
            ['at', point.x, point.y],
            ['uuid', Utils.uuid('no_connect:' + key)]
        ])
    }

    /**
     * Builds one junction.
     * @param {{ x: number, y: number }} point Place on the sheet.
     * @param {string | number} id Id of the junction.
     * @param {number} diameter Diameter, or zero for the one of KiCad.
     * @returns {Array}
     */
    static #junctionNode(point, id, diameter) {
        return [
            'junction',
            ['at', point.x, point.y],
            ['diameter', diameter],
            ['color', 0, 0, 0, 0],
            ['uuid', Utils.uuid('junction:' + id)]
        ]
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicBuilder.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicBuilder)
