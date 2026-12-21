// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicInstances as Instances } from './CircuitJsonKicadProjectSchematicInstances.mjs'
import { CircuitJsonKicadProjectSchematicShapes as Shapes } from './CircuitJsonKicadProjectSchematicShapes.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const LIBRARY = 'power'
const TEXT_SIZE = 1.27
const VALUE_DISTANCE = 3.81
const LINE_STYLE = [
    ['stroke', ['width', 0], ['type', 'default']],
    ['fill', ['type', 'none']]
]
// Drawings of KiCad for a supply, which points up, and for a ground, which
// points down.
const SUPPLY_LINES = [
    [
        [-0.762, 1.27],
        [0, 2.54],
        [0.762, 1.27]
    ],
    [
        [0, 0],
        [0, 2.54]
    ]
]
const GROUND_LINES = [
    [
        [0, 0],
        [0, -1.27],
        [1.27, -1.27],
        [0, -2.54],
        [-1.27, -1.27],
        [0, -1.27]
    ]
]
// KiCad turns symbols counter-clockwise.
const SUPPLY_ANGLES = Object.freeze({ up: 0, left: 90, down: 180, right: 270 })
const GROUND_ANGLES = Object.freeze({ down: 0, right: 90, up: 180, left: 270 })
const VECTORS = Object.freeze({
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 }
})

/**
 * Writes names of nets as power symbols. KiCad gives a net the value of a power
 * symbol at one of its points, wherever the text of that value stands.
 */
export class CircuitJsonKicadProjectSchematicPowerSymbols {
    /**
     * Returns the name of the symbol that draws a label.
     * @param {object} element Label row.
     * @returns {string} Empty for a label without a symbol of a known name.
     */
    static symbolName(element) {
        return Utils.text(
            element.symbol_name ||
                element.symbolName ||
                element.metadata?.kicad_symbol?.name ||
                element.metadata?.kicadSymbol?.name
        )
    }

    /**
     * Collects the rows that draw the symbols of labels.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {Map<string, object[]>} Rows by label id.
     */
    static drawings(elements) {
        const drawings = new Map()
        for (const element of elements) {
            const id = Utils.text(element?.schematic_net_label_id)
            if (!id || !Shapes.isShape(element)) continue
            if (!drawings.has(id)) drawings.set(id, [])
            drawings.get(id).push(element)
        }
        return drawings
    }

    /**
     * Describes a label that a symbol draws, or that stands beside its net.
     * @param {object} label Label with its symbol and the point it connects.
     * @param {string} direction Direction in which the label extends.
     * @param {string} seed Seed of the unique id.
     * @returns {object}
     */
    static ofLabel(label, direction, seed) {
        const { symbolName, shapes } = label
        const point = label.connection || label.point
        const isBeside = point.x !== label.point.x || point.y !== label.point.y
        const { x, y } = VECTORS[direction]
        const isGround = /gnd|ground|earth|vss/iu.test(symbolName)
        const isKnown = Boolean(symbolName && !shapes.length)
        return {
            name: symbolName || label.text,
            value: label.text,
            drawing: isKnown ? (isGround ? 'ground' : 'supply') : 'none',
            shapes,
            angle: isKnown
                ? (isGround ? GROUND_ANGLES : SUPPLY_ANGLES)[direction]
                : 0,
            point,
            valuePoint:
                isBeside || shapes.length
                    ? label.point
                    : {
                          x: Utils.round(point.x + x * VALUE_DISTANCE),
                          y: Utils.round(point.y + y * VALUE_DISTANCE)
                      },
            isHidden: false,
            seed
        }
    }

    /**
     * Describes a name that the drawing of the source does not show.
     * @param {{ name: string, connection: { x: number, y: number } }} name Name with the point it connects.
     * @param {string} seed Seed of the unique id.
     * @returns {object}
     */
    static ofName({ name, connection }, seed) {
        return {
            name,
            value: name,
            drawing: 'none',
            shapes: [],
            angle: 0,
            point: connection,
            valuePoint: connection,
            isHidden: true,
            seed
        }
    }

    /**
     * Builds the library symbols and the placed symbols. Symbols with the same
     * name and the same drawing share one library symbol.
     * @param {object} context Export context.
     * @param {object[]} symbols Described power symbols.
     * @param {Set<string>} usedNames Names of the other symbols of the sheet.
     * @returns {{ library: Array[], placed: Array[] }}
     */
    static nodes(context, symbols, usedNames) {
        const names = new Map()
        const library = []
        const used = new Set(usedNames)
        const placed = symbols.map((symbol, index) => {
            const item = Utils.safeName(symbol.name.replace(/^.*:/u, ''))
            const shapes =
                CircuitJsonKicadProjectSchematicPowerSymbols.#shapeNodes(
                    context,
                    symbol
                )
            const key = JSON.stringify([item, symbol.drawing, shapes])
            if (!names.has(key)) {
                let name = item
                for (let number = 1; used.has(name); number += 1) {
                    name = item + '_' + number
                }
                used.add(name)
                names.set(key, name)
                library.push(
                    CircuitJsonKicadProjectSchematicPowerSymbols.#libraryNode(
                        name,
                        item,
                        symbol.drawing,
                        shapes
                    )
                )
            }
            const libId = symbol.name.includes(':')
                ? symbol.name
                : LIBRARY + ':' + item
            return CircuitJsonKicadProjectSchematicPowerSymbols.#placedNode(
                context,
                symbol,
                libId,
                names.get(key),
                '#PWR' + (index + 1)
            )
        })
        return { library, placed }
    }

    /**
     * Builds the drawing that the source has for a symbol.
     * @param {object} context Export context.
     * @param {object} symbol Described power symbol.
     * @returns {Array[]}
     */
    static #shapeNodes(context, { shapes, point }) {
        const place = Shapes.aroundPagePoint(
            SchematicTransform.forContext(context),
            point
        )
        return shapes.map((shape) => Shapes.node(shape, place)).filter(Boolean)
    }

    /**
     * Builds the library symbol of one name.
     * @param {string} name Name of the symbol in the sheet.
     * @param {string} value Default value.
     * @param {string} drawing Kind of drawing.
     * @param {Array[]} shapes Shape nodes of a drawing of its own.
     * @returns {Array}
     */
    static #libraryNode(name, value, drawing, shapes) {
        const lines =
            { supply: SUPPLY_LINES, ground: GROUND_LINES }[drawing] || []
        const textY = drawing === 'ground' ? -VALUE_DISTANCE : VALUE_DISTANCE
        return [
            'symbol',
            name,
            ['power'],
            ['pin_numbers', 'hide'],
            ['pin_names', ['offset', 0], 'hide'],
            ['exclude_from_sim', 'no'],
            ['in_bom', 'no'],
            ['on_board', 'no'],
            CircuitJsonKicadProjectSchematicPowerSymbols.#propertyNode(
                'Reference',
                '#PWR',
                { x: 0, y: 0 },
                true
            ),
            CircuitJsonKicadProjectSchematicPowerSymbols.#propertyNode(
                'Value',
                value,
                { x: 0, y: textY },
                false
            ),
            ...lines.map((points) => [
                'polyline',
                ['pts', ...points.map(([x, y]) => ['xy', x, y])],
                ...LINE_STYLE
            ]),
            ...shapes,
            [
                'pin',
                'power_in',
                'line',
                ['at', 0, 0, drawing === 'ground' ? 270 : 90],
                ['length', 0],
                ['name', '~'],
                ['number', '1']
            ]
        ]
    }

    /**
     * Builds one placed power symbol.
     * @param {object} context Export context.
     * @param {object} symbol Described power symbol.
     * @param {string} libId Library id of the symbol.
     * @param {string} name Name of the symbol in the sheet.
     * @param {string} reference Reference of the symbol.
     * @returns {Array}
     */
    static #placedNode(context, symbol, libId, name, reference) {
        return [
            'symbol',
            ['lib_id', libId],
            ['lib_name', name],
            ['at', symbol.point.x, symbol.point.y, symbol.angle],
            ['unit', 1],
            ['exclude_from_sim', 'no'],
            ['in_bom', 'no'],
            ['on_board', 'no'],
            ['dnp', 'no'],
            ['uuid', Utils.uuid(symbol.seed)],
            CircuitJsonKicadProjectSchematicPowerSymbols.#propertyNode(
                'Reference',
                reference,
                symbol.point,
                true
            ),
            CircuitJsonKicadProjectSchematicPowerSymbols.#propertyNode(
                'Value',
                symbol.value,
                symbol.valuePoint,
                symbol.isHidden,
                // A field turns with its symbol, but its text stays level.
                symbol.angle % 180
            ),
            Instances.node(context, reference, 1)
        ]
    }

    /**
     * Builds one property.
     * @param {string} name Property name.
     * @param {string} value Property value.
     * @param {{ x: number, y: number }} point Place of the text.
     * @param {boolean} isHidden Whether KiCad hides the text.
     * @param {number} [angle] Angle of the text.
     * @returns {Array}
     */
    static #propertyNode(name, value, point, isHidden, angle = 0) {
        return [
            'property',
            name,
            value,
            ['at', point.x, point.y, angle],
            [
                'effects',
                ['font', ['size', TEXT_SIZE, TEXT_SIZE]],
                ...(isHidden ? [['hide']] : [])
            ]
        ]
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicPowerSymbols.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicPowerSymbols)
