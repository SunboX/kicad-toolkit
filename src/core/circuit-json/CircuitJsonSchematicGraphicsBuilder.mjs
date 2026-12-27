// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadArcGeometry } from '../kicad/KicadArcGeometry.mjs'
import { KicadSchematicBezier } from '../kicad/KicadSchematicBezier.mjs'
import { KicadSchematicFill } from '../kicad/KicadSchematicFill.mjs'
import { KicadSchematicPolyline } from '../kicad/KicadSchematicPolyline.mjs'
import { KicadSchematicTextPlacement } from '../kicad/KicadSchematicTextPlacement.mjs'
import { KicadTextFont } from '../kicad/KicadTextFont.mjs'
import { CircuitJsonModelAdapterElements } from './CircuitJsonModelAdapterElements.mjs'
import { CircuitJsonSchematicDocumentGraphicsBuilder } from './CircuitJsonSchematicDocumentGraphicsBuilder.mjs'
import { CircuitJsonModelAdapterPrimitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { CircuitJsonSchematicTraceBuilder } from './CircuitJsonSchematicTraceBuilder.mjs'

const Elements = CircuitJsonModelAdapterElements
const Primitives = CircuitJsonModelAdapterPrimitives
const DEFAULT_INK = '#1f2430'
const DEFAULT_STROKE_WIDTH = 0.15
const ELLIPSE_SEGMENTS = 48
const LABEL_TYPES = Object.freeze(['local', 'global', 'hierarchical'])

/** Projects normalized KiCad schematic graphics into canonical CircuitJSON. */
export class CircuitJsonSchematicGraphicsBuilder {
    /**
     * Appends graphical and document-layout rows.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable document id scope.
     * @param {{ componentIds?: Map<unknown, string>, consumedSegments?: Set<string>, labelNetIds?: Map<object, string>, netIds?: Map<string, string>, rendererModel?: Record<string, any> }} [context] Projection context.
     * @returns {{ assets: object[], diagnostics: object[] }} Image result.
     */
    static append(circuitJson, schematic, idScope, context = {}) {
        const owners = CircuitJsonSchematicGraphicsBuilder.#owners(
            schematic,
            idScope,
            context.componentIds
        )
        const ownedContext = { ...context, owners }
        CircuitJsonSchematicGraphicsBuilder.#appendLines(
            circuitJson,
            schematic,
            idScope,
            ownedContext
        )
        CircuitJsonSchematicGraphicsBuilder.#appendTexts(
            circuitJson,
            schematic,
            idScope,
            ownedContext
        )
        CircuitJsonSchematicGraphicsBuilder.#appendRectangles(
            circuitJson,
            schematic,
            idScope,
            owners
        )
        CircuitJsonSchematicGraphicsBuilder.#appendEllipses(
            circuitJson,
            schematic,
            idScope,
            owners
        )
        CircuitJsonSchematicGraphicsBuilder.#appendArcs(
            circuitJson,
            schematic,
            idScope,
            owners
        )
        CircuitJsonSchematicGraphicsBuilder.#appendPaths(
            circuitJson,
            schematic,
            idScope,
            owners
        )
        return CircuitJsonSchematicDocumentGraphicsBuilder.append(
            circuitJson,
            schematic,
            idScope,
            { componentIds: context.componentIds }
        )
    }

    /**
     * Appends unconsumed schematic lines.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Record<string, any>} context Projection context.
     * @returns {void}
     */
    static #appendLines(circuitJson, schematic, idScope, context) {
        const consumed = context.consumedSegments || new Set()
        const netIds = context.netIds || new Map()
        for (const [lineIndex, line] of Primitives.array(
            schematic.lines
        ).entries()) {
            if (
                consumed.has(CircuitJsonSchematicTraceBuilder.segmentKey(line))
            ) {
                continue
            }
            const lineElement = {
                type: 'schematic_line',
                schematic_line_id:
                    CircuitJsonSchematicGraphicsBuilder.#elementId(
                        idScope,
                        'schematic_line',
                        line,
                        lineIndex
                    ),
                x1: Primitives.number(line.x1, 0),
                y1: Primitives.number(line.y1, 0),
                x2: Primitives.number(line.x2, 0),
                y2: Primitives.number(line.y2, 0),
                ...CircuitJsonSchematicGraphicsBuilder.#stroke(line),
                ...CircuitJsonSchematicGraphicsBuilder.#ownership(
                    line,
                    context.owners
                )
            }
            circuitJson.push(lineElement)
            if (!CircuitJsonSchematicGraphicsBuilder.#isElectricalLine(line)) {
                continue
            }
            const sourceTraceId = Primitives.id(idScope, [
                'source_trace',
                line.netName || line.netIndex || lineIndex
            ])
            const sourceNetId = Elements.sourceNetIdForPrimitive(
                circuitJson,
                idScope,
                line,
                netIds
            )
            circuitJson.push(
                {
                    type: 'source_trace',
                    source_trace_id: sourceTraceId,
                    connected_source_port_ids: [],
                    connected_source_net_ids: sourceNetId ? [sourceNetId] : []
                },
                {
                    type: 'schematic_trace',
                    schematic_trace_id: Primitives.id(idScope, [
                        'schematic_trace',
                        lineIndex
                    ]),
                    source_trace_id: sourceTraceId,
                    junctions: [],
                    edges: [
                        {
                            from: { x: lineElement.x1, y: lineElement.y1 },
                            to: { x: lineElement.x2, y: lineElement.y2 }
                        }
                    ]
                }
            )
        }
    }

    /**
     * Appends standalone texts and net labels. A label belongs to the net that
     * it was found on, also where that net takes its name from another label.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Record<string, any>} context Projection context.
     * @returns {void}
     */
    static #appendTexts(circuitJson, schematic, idScope, context) {
        for (const [textIndex, text] of Primitives.array(
            schematic.texts
        ).entries()) {
            const textValue = Primitives.string(
                text.text || text.value || text.name,
                ''
            )
            const position = Primitives.point(text.x, text.y)
            if (Primitives.isNetLabel(text)) {
                const sourceNetId =
                    context.labelNetIds?.get(text) ||
                    Primitives.sourceNetId(idScope, textValue || textIndex)
                Elements.appendMissingSourceNet(
                    circuitJson,
                    sourceNetId,
                    textValue || String(textIndex)
                )
                circuitJson.push({
                    type: 'schematic_net_label',
                    schematic_net_label_id:
                        CircuitJsonSchematicGraphicsBuilder.#labelId(
                            idScope,
                            textIndex
                        ),
                    source_net_id: sourceNetId,
                    center: position,
                    anchor_side: 'top',
                    text: textValue,
                    ...CircuitJsonSchematicGraphicsBuilder.#labelDrawing(text)
                })
                continue
            }
            circuitJson.push({
                type: 'schematic_text',
                schematic_text_id:
                    CircuitJsonSchematicGraphicsBuilder.#elementId(
                        idScope,
                        'schematic_text',
                        text,
                        textIndex
                    ),
                text: textValue,
                font_size: Primitives.number(text.fontSize, 1.27),
                ...KicadTextFont.sheetRow(text),
                ...CircuitJsonSchematicGraphicsBuilder.#textPlacement(text),
                color: CircuitJsonSchematicGraphicsBuilder.#ink(text),
                ...(text.propertyName
                    ? { source_text_kind: text.propertyName }
                    : {}),
                ...CircuitJsonSchematicGraphicsBuilder.#ownership(
                    text,
                    context.owners
                )
            })
        }
    }

    /**
     * Describes how KiCad draws a label. Its name extends from its point in the
     * direction that the axis of its angle and its alignment tell together. The
     * value of a power symbol names a net too, but it is none of these labels.
     * @param {Record<string, any>} text Native text that names a net.
     * @returns {{ label_type?: string, label_shape?: string, facing_direction?: string }}
     */
    static #labelDrawing(text) {
        if (!LABEL_TYPES.includes(text.labelKind)) return {}
        const quarters = Math.round(Primitives.number(text.rotation, 0) / 90)
        const [forward, backward] =
            quarters % 2 === 0 ? ['right', 'left'] : ['up', 'down']
        return {
            label_type: text.labelKind,
            ...(text.shape ? { label_shape: text.shape } : {}),
            facing_direction: text.font?.hAlign === 'right' ? backward : forward
        }
    }

    /**
     * Appends rectangle primitives.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Map<string, object>} owners Owners of the drawings.
     * @returns {void}
     */
    static #appendRectangles(circuitJson, schematic, idScope, owners) {
        for (const [index, rectangle] of Primitives.array(
            schematic.rectangles
        ).entries()) {
            const width = Primitives.number(rectangle.width, 0)
            const height = Primitives.number(rectangle.height, 0)
            circuitJson.push({
                type: 'schematic_rect',
                schematic_rect_id:
                    CircuitJsonSchematicGraphicsBuilder.#elementId(
                        idScope,
                        'schematic_rect',
                        rectangle,
                        index
                    ),
                center: Primitives.point(
                    Primitives.number(rectangle.x, 0) + width / 2,
                    Primitives.number(rectangle.y, 0) + height / 2
                ),
                width,
                height,
                ...(rectangle.radius > 0
                    ? { corner_radius: rectangle.radius }
                    : {}),
                rotation: Primitives.number(rectangle.rotation, 0),
                ...CircuitJsonSchematicGraphicsBuilder.#stroke(rectangle),
                ...CircuitJsonSchematicGraphicsBuilder.#fill(rectangle),
                ...CircuitJsonSchematicGraphicsBuilder.#ownership(
                    rectangle,
                    owners
                )
            })
        }
    }

    /**
     * Appends circles and sampled unequal ellipses.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Map<string, object>} owners Owners of the drawings.
     * @returns {void}
     */
    static #appendEllipses(circuitJson, schematic, idScope, owners) {
        for (const [index, ellipse] of Primitives.array(
            schematic.ellipses
        ).entries()) {
            const radiusX = Math.abs(Primitives.number(ellipse.radiusX, 0))
            const radiusY = Math.abs(Primitives.number(ellipse.radiusY, 0))
            if (Math.abs(radiusX - radiusY) <= 0.000001) {
                circuitJson.push({
                    type: 'schematic_circle',
                    schematic_circle_id:
                        CircuitJsonSchematicGraphicsBuilder.#elementId(
                            idScope,
                            'schematic_circle',
                            ellipse,
                            index
                        ),
                    center: Primitives.point(ellipse.x, ellipse.y),
                    radius: radiusX,
                    ...CircuitJsonSchematicGraphicsBuilder.#stroke(ellipse),
                    ...CircuitJsonSchematicGraphicsBuilder.#fill(ellipse),
                    ...CircuitJsonSchematicGraphicsBuilder.#ownership(
                        ellipse,
                        owners
                    )
                })
                continue
            }
            CircuitJsonSchematicGraphicsBuilder.#appendPath(
                circuitJson,
                idScope,
                ellipse,
                index,
                CircuitJsonSchematicGraphicsBuilder.#ellipsePoints(ellipse),
                owners,
                'schematic_ellipse'
            )
        }
    }

    /**
     * Appends exact circular arcs or a degenerate path fallback.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Map<string, object>} owners Owners of the drawings.
     * @returns {void}
     */
    static #appendArcs(circuitJson, schematic, idScope, owners) {
        for (const [index, primitive] of Primitives.array(
            schematic.arcs
        ).entries()) {
            const start = Primitives.point(
                primitive.start?.x,
                primitive.start?.y
            )
            const mid = Primitives.point(primitive.mid?.x, primitive.mid?.y)
            const end = Primitives.point(primitive.end?.x, primitive.end?.y)
            const arc = KicadArcGeometry.fromThreePoints(start, mid, end)
            if (!arc) {
                CircuitJsonSchematicGraphicsBuilder.#appendPath(
                    circuitJson,
                    idScope,
                    primitive,
                    index,
                    [start, mid, end],
                    owners,
                    'schematic_arc_path'
                )
                continue
            }
            circuitJson.push({
                type: 'schematic_arc',
                schematic_arc_id:
                    CircuitJsonSchematicGraphicsBuilder.#elementId(
                        idScope,
                        'schematic_arc',
                        primitive,
                        index
                    ),
                center: Primitives.point(arc.center.x, arc.center.y),
                radius: Primitives.round(arc.radius),
                start_angle_degrees: Primitives.round(arc.startAngle),
                end_angle_degrees: Primitives.round(arc.endAngle),
                direction: arc.sweep ? 'clockwise' : 'counterclockwise',
                ...CircuitJsonSchematicGraphicsBuilder.#stroke(primitive),
                ...CircuitJsonSchematicGraphicsBuilder.#ownership(
                    primitive,
                    owners
                )
            })
        }
    }

    /**
     * Appends bezier, polygon, and rule-area paths.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Map<string, object>} owners Owners of the drawings.
     * @returns {void}
     */
    static #appendPaths(circuitJson, schematic, idScope, owners) {
        for (const [index, bezier] of Primitives.array(
            schematic.beziers
        ).entries()) {
            CircuitJsonSchematicGraphicsBuilder.#appendPath(
                circuitJson,
                idScope,
                bezier,
                index,
                CircuitJsonSchematicGraphicsBuilder.#bezierPoints(bezier),
                owners,
                'schematic_bezier'
            )
        }
        const polygons = [
            ...Primitives.array(schematic.polygons),
            ...Primitives.array(schematic.regions).map((region) => ({
                ...region,
                points: KicadSchematicPolyline.closed(
                    Primitives.array(region.points)
                )
            }))
        ]
        for (const [index, polygon] of polygons.entries()) {
            CircuitJsonSchematicGraphicsBuilder.#appendPath(
                circuitJson,
                idScope,
                polygon,
                index,
                Primitives.array(polygon.points).map((point) =>
                    Primitives.point(point?.x, point?.y)
                ),
                owners,
                'schematic_polygon'
            )
        }
    }

    /**
     * Appends one canonical schematic path.
     * @param {object[]} circuitJson CircuitJSON target.
     * @param {string} idScope Stable id scope.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {number} index Primitive index.
     * @param {object[]} points Path points.
     * @param {Map<string, object>} owners Owners of the drawings.
     * @param {string} idFamily Stable id family.
     * @returns {void}
     */
    static #appendPath(
        circuitJson,
        idScope,
        primitive,
        index,
        points,
        owners,
        idFamily
    ) {
        if (points.length < 2) return
        circuitJson.push({
            type: 'schematic_path',
            schematic_path_id: CircuitJsonSchematicGraphicsBuilder.#elementId(
                idScope,
                idFamily,
                primitive,
                index
            ),
            points,
            stroke_color: CircuitJsonSchematicGraphicsBuilder.#ink(primitive),
            ...CircuitJsonSchematicGraphicsBuilder.#stroke(primitive, false),
            ...CircuitJsonSchematicGraphicsBuilder.#fill(primitive),
            ...CircuitJsonSchematicGraphicsBuilder.#ownership(primitive, owners)
        })
    }

    /**
     * Builds a stable element id from source identity.
     * @param {string} idScope Stable id scope.
     * @param {string} family Element family.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {number} index Primitive index.
     * @returns {string} Stable id.
     */
    static #elementId(idScope, family, primitive, index) {
        return Primitives.id(idScope, [
            family,
            primitive.uuid || primitive.id || primitive.ownerIndex || index
        ])
    }

    /**
     * Builds stroke fields supported by canonical schematic graphics.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {boolean} [includeColor] Whether to use the `color` field.
     * @returns {object} Stroke fields.
     */
    static #stroke(primitive, includeColor = true) {
        return {
            // KiCad stores width zero for strokes of the default width.
            stroke_width:
                Primitives.number(
                    primitive.lineWidth ?? primitive.width,
                    DEFAULT_STROKE_WIDTH
                ) || DEFAULT_STROKE_WIDTH,
            is_dashed:
                Boolean(primitive.dashed) ||
                !['', 'default', 'solid'].includes(
                    String(primitive.strokeStyle || '').toLowerCase()
                ),
            ...(includeColor
                ? { color: CircuitJsonSchematicGraphicsBuilder.#ink(primitive) }
                : {})
        }
    }

    /**
     * Builds fill fields supported by canonical schematic graphics.
     * @param {Record<string, any>} primitive Native primitive.
     * @returns {object} Fill fields.
     */
    static #fill(primitive) {
        const fillColor = KicadSchematicFill.color(primitive, {
            stroke: CircuitJsonSchematicGraphicsBuilder.#ink(primitive),
            layer: CircuitJsonSchematicGraphicsBuilder.#ink({
                color: primitive.color
            })
        })
        return {
            is_filled:
                Boolean(primitive.isSolid) ||
                KicadSchematicFill.isFilled(primitive),
            ...(fillColor ? { fill_color: String(fillColor) } : {})
        }
    }

    /**
     * Resolves a canonical ink color.
     * @param {Record<string, any>} primitive Native primitive.
     * @returns {string} CSS color.
     */
    static #ink(primitive) {
        return String(primitive.strokeColor || primitive.color || DEFAULT_INK)
    }

    /**
     * Names what the drawings of a sheet belong to: the component of a placed
     * symbol, or the label with the value of a power symbol, which is no part.
     * @param {Record<string, any>} schematic Native schematic model.
     * @param {string} idScope Stable id scope.
     * @param {Map<unknown, string>} [componentIds] Component ids by owner key.
     * @returns {Map<unknown, { schematic_component_id?: string, schematic_net_label_id?: string }>}
     */
    static #owners(schematic, idScope, componentIds = new Map()) {
        const owners = new Map(
            [...componentIds].map(([key, id]) => [
                key,
                { schematic_component_id: id }
            ])
        )
        for (const [index, text] of Primitives.array(
            schematic.texts
        ).entries()) {
            const key = String(text.ownerIndex ?? '').trim()
            if (!key || owners.has(key) || !Primitives.isNetLabel(text)) {
                continue
            }
            owners.set(key, {
                schematic_net_label_id:
                    CircuitJsonSchematicGraphicsBuilder.#labelId(idScope, index)
            })
        }
        return owners
    }

    /**
     * Returns the id of the label that a text of the sheet becomes.
     * @param {string} idScope Stable id scope.
     * @param {number} index Position among the texts.
     * @returns {string}
     */
    static #labelId(idScope, index) {
        return Primitives.id(idScope, ['schematic_net_label', index])
    }

    /**
     * Returns the reference of a drawing to what it belongs to.
     * @param {Record<string, any>} primitive Native primitive.
     * @param {Map<unknown, object>} owners Owners of the drawings.
     * @returns {{ schematic_component_id?: string, schematic_net_label_id?: string }}
     */
    static #ownership(primitive, owners) {
        for (const key of [
            primitive.ownerIndex,
            primitive.componentIndex,
            primitive.ownerId
        ]) {
            const owner = owners.get(String(key ?? '').trim())
            if (owner) return owner
        }
        return {}
    }

    /**
     * Checks whether a native line carries electrical semantics.
     * @param {Record<string, any>} line Native line.
     * @returns {boolean} Electrical status.
     */
    static #isElectricalLine(line) {
        return String(line.sourceType || '').toLowerCase() === 'wire'
    }

    /**
     * Samples a cubic bezier deterministically.
     * @param {Record<string, any>} bezier Native bezier.
     * @returns {object[]} Sampled points.
     */
    static #bezierPoints(bezier) {
        const controlPoints = Primitives.array(bezier.points).map((point) =>
            Primitives.point(point?.x, point?.y)
        )
        return KicadSchematicBezier.points(controlPoints).map((point) =>
            Primitives.point(point.x, point.y)
        )
    }

    /**
     * Samples an unequal ellipse as one closed polyline.
     * @param {Record<string, any>} ellipse Native ellipse.
     * @returns {object[]} Sampled points.
     */
    static #ellipsePoints(ellipse) {
        const center = Primitives.point(ellipse.x, ellipse.y)
        const radiusX = Math.abs(Primitives.number(ellipse.radiusX, 0))
        const radiusY = Math.abs(Primitives.number(ellipse.radiusY, 0))
        return Array.from({ length: ELLIPSE_SEGMENTS }, (_, index) => {
            const angle = (index / ELLIPSE_SEGMENTS) * Math.PI * 2
            return Primitives.point(
                center.x + Math.cos(angle) * radiusX,
                center.y + Math.sin(angle) * radiusY
            )
        })
    }

    /**
     * Resolves the place, the anchor, and the rotation of a text row. Rows turn
     * clockwise. The texts of a symbol turn counter-clockwise as KiCad draws
     * them.
     * @param {Record<string, any>} text Native text.
     * @returns {{ position: { x: number, y: number }, anchor: string, rotation: number }}
     */
    static #textPlacement(text) {
        const isAligned =
            text.font?.hAlign || text.font?.vAlign || text.hAlign || text.vAlign
        const stated = isAligned
            ? {
                  hAlign: CircuitJsonSchematicGraphicsBuilder.#horizontalAlign(
                      text
                  ),
                  vAlign: CircuitJsonSchematicGraphicsBuilder.#verticalAlign(
                      text
                  )
              }
            : { hAlign: 'center', vAlign: 'middle' }
        if (text.sourceType === 'symbol_text') {
            return {
                position: Primitives.point(text.x, text.y),
                anchor: KicadSchematicTextPlacement.anchor(stated),
                rotation: (360 - Primitives.number(text.rotation, 0)) % 360
            }
        }
        const placement = KicadSchematicTextPlacement.of(text, stated)
        const place = KicadSchematicTextPlacement.anchorPoint(
            Primitives.point(text.x, text.y),
            placement,
            text.font
        )
        return {
            position: Primitives.point(place.x, place.y),
            anchor: KicadSchematicTextPlacement.anchor(placement),
            rotation: placement.isUpwards ? 270 : 0
        }
    }

    /**
     * Resolves horizontal alignment.
     * @param {Record<string, any>} value Native text-like row.
     * @returns {'left' | 'center' | 'right'} Alignment.
     */
    static #horizontalAlign(value) {
        const alignment = String(
            value.font?.hAlign || value.hAlign || 'left'
        ).toLowerCase()
        return ['left', 'center', 'right'].includes(alignment)
            ? alignment
            : 'left'
    }

    /**
     * Resolves vertical alignment.
     * @param {Record<string, any>} value Native text-like row.
     * @returns {'top' | 'middle' | 'bottom'} Alignment.
     */
    static #verticalAlign(value) {
        const alignment = String(
            value.font?.vAlign || value.vAlign || 'bottom'
        ).toLowerCase()
        if (alignment === 'center') return 'middle'
        return ['top', 'middle', 'bottom'].includes(alignment)
            ? alignment
            : 'bottom'
    }
}

Object.freeze(CircuitJsonSchematicGraphicsBuilder.prototype)
Object.freeze(CircuitJsonSchematicGraphicsBuilder)
