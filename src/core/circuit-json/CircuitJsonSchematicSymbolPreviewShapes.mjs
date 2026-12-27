// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadArcGeometry } from '../kicad/KicadArcGeometry.mjs'
import { KicadSchematicBezier } from '../kicad/KicadSchematicBezier.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicSymbolPreviewLayout } from './CircuitJsonSchematicSymbolPreviewLayout.mjs'

const Primitives = CircuitJsonModelAdapterPrimitives
const Layout = CircuitJsonSchematicSymbolPreviewLayout
const INK = '#1f2430'
const LINE_WIDTH = 0.15
const ARC_SEGMENT_DEGREES = 5

/**
 * Draws the shapes of one unit of a library symbol the way KiCad paints them.
 * The rows are named after the position of a shape in the whole symbol.
 */
export class CircuitJsonSchematicSymbolPreviewShapes {
    /**
     * Returns the color of every line without a color of its own. It is the
     * one of sheets, and rows state it because an area in line color has to
     * name the same.
     * @returns {string}
     */
    static get ink() {
        return INK
    }

    /**
     * Returns the rows of all shapes in the order KiCad paints them: areas in
     * body color or in a color of their own, areas in line color, and the lines
     * above them. Rectangles and circles carry area and line in one row.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @param {{ schematic_component_id: string, schematic_symbol_id: string }} owner Component and symbol the rows belong to.
     * @returns {object[]}
     */
    static rows(idScope, symbol, owner) {
        const row = (type, family, order, fields) => ({
            type,
            [type + '_id']: Primitives.id(idScope, [
                type,
                family,
                owner.schematic_symbol_id,
                ...order
            ]),
            ...owner,
            ...fields
        })
        const open = CircuitJsonSchematicSymbolPreviewShapes.#openShapes(symbol)
        const areas = open.filter(
            ({ area, fill }) => fill.is_filled && area.length > 2
        )
        const inLineColor = ({ shape }) => shape.fill?.type === 'outline'

        return [
            ...CircuitJsonSchematicSymbolPreviewShapes.#boxes(symbol).map(
                ({ family, shape }) =>
                    row('schematic_rect', family, [shape.index], {
                        ...CircuitJsonSchematicSymbolPreviewShapes.#box(shape),
                        ...CircuitJsonSchematicSymbolPreviewShapes.#line(shape),
                        ...CircuitJsonSchematicSymbolPreviewShapes.#fill(shape)
                    })
            ),
            ...Primitives.array(symbol.graphics?.circles).map((shape) =>
                row('schematic_circle', '', [shape.index], {
                    center: Layout.point(shape.center),
                    radius: Primitives.number(shape.radius, 0),
                    ...CircuitJsonSchematicSymbolPreviewShapes.#line(shape),
                    ...CircuitJsonSchematicSymbolPreviewShapes.#fill(shape)
                })
            ),
            ...[
                ...areas.filter((entry) => !inLineColor(entry)),
                ...areas.filter(inLineColor)
            ].map(({ family, shape, area, fill }) =>
                row('schematic_path', family + '_area', [shape.index], {
                    points: area,
                    stroke_width: 0,
                    ...fill
                })
            ),
            ...open.flatMap((entry) =>
                CircuitJsonSchematicSymbolPreviewShapes.#lineRows(row, entry)
            )
        ]
    }

    /**
     * Returns points around everything the shapes of a symbol cover.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @returns {{ x: number, y: number }[]}
     */
    static points(symbol) {
        return [
            ...CircuitJsonSchematicSymbolPreviewShapes.#boxes(symbol).flatMap(
                ({ shape }) => [
                    Layout.point(shape.start),
                    Layout.point(shape.end)
                ]
            ),
            ...Primitives.array(symbol.graphics?.circles).flatMap((shape) => {
                const { x, y } = Layout.point(shape.center)
                const radius = Primitives.number(shape.radius, 0) || 0
                return [
                    { x: x - radius, y: y - radius },
                    { x: x + radius, y: y + radius }
                ]
            }),
            ...CircuitJsonSchematicSymbolPreviewShapes.#openShapes(
                symbol
            ).flatMap(({ corners, line, area, fill }) => [
                ...corners,
                ...line,
                ...(fill.is_filled ? area : [])
            ])
        ]
    }

    /**
     * Returns the rectangles and the frames of the text boxes.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @returns {{ family: string, shape: Record<string, any> }[]}
     */
    static #boxes(symbol) {
        const entries = (family, shapes) =>
            Primitives.array(shapes).map((shape) => ({ family, shape }))
        return [
            ...entries('', symbol.graphics?.rectangles),
            ...entries('text_box', symbol.textBoxes).filter(
                ({ shape }) => !shape.hidden
            )
        ]
    }

    /**
     * Returns the shapes whose line may stay open: polylines, arcs, and curves.
     * @param {Record<string, any>} symbol Drawing of one unit.
     * @returns {{ family: string, shape: Record<string, any>, fill: { is_filled: boolean, fill_color?: string }, corners: { x: number, y: number }[], line: { x: number, y: number }[], area: { x: number, y: number }[] }[]}
     */
    static #openShapes(symbol) {
        const entries = (family, shapes, outline) =>
            Primitives.array(shapes).map((shape) => ({
                family,
                shape,
                fill: CircuitJsonSchematicSymbolPreviewShapes.#fill(shape),
                ...outline(shape)
            }))
        const throughPoints = (points) => {
            const line = points.map((point) => Layout.point(point))
            return { corners: [], line, area: line }
        }
        return [
            ...entries('polyline', symbol.graphics?.lines, (shape) =>
                throughPoints(Primitives.array(shape.points))
            ),
            ...entries(
                'arc',
                symbol.graphics?.arcs,
                CircuitJsonSchematicSymbolPreviewShapes.#arcOutline
            ),
            ...entries('bezier', symbol.graphics?.beziers, (shape) =>
                throughPoints(
                    KicadSchematicBezier.points(Primitives.array(shape.points))
                )
            )
        ]
    }

    /**
     * Returns the outline of an arc. KiCad fills it up to its center, like a
     * slice of a pie, and leaves both straight edges without a line.
     * @param {Record<string, any>} arc Parsed arc.
     * @returns {{ corners: { x: number, y: number }[], line: { x: number, y: number }[], area: { x: number, y: number }[] }}
     */
    static #arcOutline(arc) {
        const points = [arc.start, arc.mid, arc.end].map((point) =>
            Primitives.point(point?.x, point?.y)
        )
        const center = KicadArcGeometry.centerFromThreePoints(...points)
        const line = KicadArcGeometry.toPolyline(...points, {
            maxSegmentDegrees: ARC_SEGMENT_DEGREES
        }).map((point) => Layout.point(point))
        return {
            corners: points.map((point) => Layout.point(point)),
            line,
            area: center ? [...line, Layout.point(center)] : []
        }
    }

    /**
     * Returns the rows of an open line. The renderers of CircuitJSON paint
     * arcs below all paths, so the line of a filled arc is a path as well.
     * @param {(type: string, family: string, order: number[], fields: object) => object} row Row builder.
     * @param {Record<string, any>} entry Open shape.
     * @returns {object[]}
     */
    static #lineRows(row, { family, shape, fill, corners, line }) {
        const { index } = shape
        const { stroke_width, color } =
            CircuitJsonSchematicSymbolPreviewShapes.#line(shape)
        // A line row without a width would be drawn with the default width.
        if (!stroke_width || line.length < 2) return []

        if (family === 'polyline') {
            return line.slice(1).map((end, segment) =>
                row('schematic_line', 'symbol_polyline', [index, segment + 1], {
                    x1: line[segment].x,
                    y1: line[segment].y,
                    x2: end.x,
                    y2: end.y,
                    stroke_width,
                    color,
                    is_dashed: shape.stroke?.type === 'dash'
                })
            )
        }
        if (family === 'arc' && !fill.is_filled) {
            const [start, mid, end] = corners
            return [
                row('schematic_arc', '', [index], {
                    start,
                    mid,
                    end,
                    stroke_width,
                    color
                })
            ]
        }
        return [
            row('schematic_path', family, [index], {
                points: line,
                stroke_width,
                stroke_color: color,
                is_filled: false
            })
        ]
    }

    /**
     * Returns the box of a rectangle.
     * @param {Record<string, any>} rectangle Parsed rectangle.
     * @returns {{ center: { x: number, y: number }, width: number, height: number, corner_radius?: number, rotation: number }}
     */
    static #box(rectangle) {
        const start = Layout.point(rectangle.start)
        const end = Layout.point(rectangle.end)
        return {
            center: Primitives.point(
                (start.x + end.x) / 2,
                (start.y + end.y) / 2
            ),
            width: Math.abs(end.x - start.x),
            height: Math.abs(end.y - start.y),
            ...(rectangle.radius > 0
                ? { corner_radius: rectangle.radius }
                : {}),
            rotation: 0
        }
    }

    /**
     * Returns the width and the color of a line. KiCad stores zero for the
     * default width and a negative width for a shape without a line.
     * @param {Record<string, any>} shape Parsed shape.
     * @returns {{ stroke_width: number, color: string }}
     */
    static #line(shape) {
        const width = Primitives.number(shape.stroke?.width, 0)
        return {
            stroke_width: width < 0 ? 0 : width || LINE_WIDTH,
            color: shape.stroke?.color || INK
        }
    }

    /**
     * Returns the fill of a shape. KiCad leaves a symbol shape empty when its
     * file names no fill, and it does not hatch symbols.
     * @param {Record<string, any>} shape Parsed shape.
     * @returns {{ is_filled: boolean, fill_color?: string }}
     */
    static #fill(shape) {
        switch (shape.fill?.type) {
            case 'background':
                return { is_filled: true }
            case 'outline':
                return {
                    is_filled: true,
                    fill_color:
                        CircuitJsonSchematicSymbolPreviewShapes.#line(shape)
                            .color
                }
            case 'color':
                // Without a chosen color it takes the color of the layer, even
                // where the line has a color of its own.
                return {
                    is_filled: true,
                    fill_color: shape.fill.color || INK
                }
            default:
                return { is_filled: false }
        }
    }
}

Object.freeze(CircuitJsonSchematicSymbolPreviewShapes.prototype)
Object.freeze(CircuitJsonSchematicSymbolPreviewShapes)
