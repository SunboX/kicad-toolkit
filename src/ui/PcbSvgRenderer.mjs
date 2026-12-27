// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Geometry } from '../core/kicad/Geometry.mjs'
import { KicadPcbDashedStroke } from '../core/kicad/KicadPcbDashedStroke.mjs'
import { KicadArcGeometry } from '../core/kicad/KicadArcGeometry.mjs'
import { PcbSvgAuxiliaryRenderer } from './PcbSvgAuxiliaryRenderer.mjs'
import { PcbSvgBoardOutlineBuilder } from './PcbSvgBoardOutlineBuilder.mjs'
import { PcbSvgJoinedLines } from './PcbSvgJoinedLines.mjs'
import { PcbSvgKeepoutRenderer } from './PcbSvgKeepoutRenderer.mjs'
import { defaultLayerStyles, resolveStrokeWidth } from './PcbSvgLayerStyles.mjs'
import { PcbSvgObjectMarks } from './PcbSvgObjectMarks.mjs'
import { PcbSvgPadShapeRenderer } from './PcbSvgPadShapeRenderer.mjs'
import {
    componentAttributeList,
    drawingMetadataAttributeList,
    padMetadataAttributeList
} from './PcbSvgMetadata.mjs'
import { PcbSvgSemanticMetadata } from './PcbSvgSemanticMetadata.mjs'
import { PcbSvgTextRenderer } from './PcbSvgTextRenderer.mjs'
import { PcbSvgVisibility } from './PcbSvgVisibility.mjs'
import { SvgTextFormat } from './SvgTextFormat.mjs'
import {
    arcPath,
    curvePath,
    pathFromContours,
    pathFromPoints
} from './PcbSvgPathBuilder.mjs'

const defaultPadStrokeWidth = 0.16
const roundedStrokeAttributes = 'stroke-linecap="round" stroke-linejoin="round"'
// Elements that stand for several objects have no key of a single one.
const withoutKey = { 'data-element-key': undefined }

/**
 * Renders normalized KiCad boards into manual-style SVG.
 */
export class PcbSvgRenderer {
    /**
     * Renders a PCB.
     * @param {object | null} board
     * @param {{ side?: 'front' | 'back', includeOppositeCopper?: boolean }} [options]
     * @returns {string}
     */
    static render(board, options = {}) {
        // The options of this method are part of the recorded API, so it names
        // them itself.
        return renderPcbDrawing(
            board,
            {
                side: options?.side,
                includeOppositeCopper: options?.includeOppositeCopper,
                viewKind: options?.viewKind,
                layerView: options?.layerView,
                includedLayerKeys: options?.includedLayerKeys
            },
            true
        )
    }

    /**
     * Renders deterministic one-layer PCB SVG exports.
     * @param {object} board Board or wrapped document model.
     * @returns {object[]}
     */
    static renderLayerSvgs(board) {
        const renderBoardModel = PcbSvgRenderer.resolveBoardModel(board)
        if (!renderBoardModel) return []

        return PcbSvgSemanticMetadata.displayLayerDescriptors(
            renderBoardModel
        ).map((layerView) => {
            const filtered = PcbSvgSemanticMetadata.filterBoardForLayer(
                renderBoardModel,
                layerView
            )
            return {
                ...layerView,
                svg: PcbSvgRenderer.render(filtered, {
                    viewKind: 'layer',
                    layerView,
                    includedLayerKeys: [layerView.layerKey]
                })
            }
        })
    }

    /**
     * Resolves a raw KiCad board from either raw or wrapped document models.
     * @param {object | null} value Input board or document model.
     * @returns {object | null}
     */
    static resolveBoardModel(value) {
        if (!value) return null
        if (value?.pcb?.kicadBoard) return value.pcb.kicadBoard
        return value
    }

    /**
     * Resolves the side requested by either options or a side-resolved model.
     * @param {object | null} value Original renderer input.
     * @param {object | null} board Resolved raw board model.
     * @returns {'front' | 'back'}
     */
    static resolveRenderSide(value, board) {
        if (value?.renderSide === 'back' || board?.renderSide === 'back') {
            return 'back'
        }
        return 'front'
    }

    /**
     * Renders empty placeholder SVG.
     * @returns {string}
     */
    static renderEmpty() {
        return [
            '<svg xmlns="http://www.w3.org/2000/svg" class="pcb-svg pcb-svg--empty" viewBox="0 0 100 60" role="img" aria-label="Drop board file">',
            '<rect x="1" y="1" width="98" height="58" rx="2" fill="#f7f8f9" stroke="#8d98a4" stroke-width="0.35" stroke-dasharray="1.4 1.2"/>',
            '<text x="50" y="28" text-anchor="middle" fill="#1f2430" font-size="4.5" font-weight="700">Drop board file</text>',
            '<text x="50" y="35.5" text-anchor="middle" fill="#6a7280" font-size="3.5">.kicad_pcb or project .zip</text>',
            '</svg>'
        ].join('')
    }
}

/**
 * Writes the drawing of a board with or without its metadata.
 * @param {object | null} board Board or document model.
 * @param {object} options Options of `PcbSvgRenderer.render()`.
 * @param {boolean} hasMetadata Whether to write the `<metadata>` element.
 * @returns {string}
 */
export function renderPcbDrawing(board, options, hasMetadata) {
    const renderBoardModel = PcbSvgRenderer.resolveBoardModel(board)
    if (!renderBoardModel) return PcbSvgRenderer.renderEmpty()

    const side =
        options.side ||
        PcbSvgRenderer.resolveRenderSide(board, renderBoardModel)
    const includeOppositeCopper = options.includeOppositeCopper === true
    const layerStyles = defaultLayerStyles()
    const viewBounds = Geometry.expandBounds(renderBoardModel.bounds, 4)
    const visiblePads = renderBoardModel.pads.filter((pad) => {
        return (
            PcbSvgVisibility.isVisibleOnSide(pad, side) ||
            (includeOppositeCopper &&
                PcbSvgVisibility.isOppositeSideCopperPad(pad, side))
        )
    })
    const visibleDrawings = renderBoardModel.drawings.filter((drawing) => {
        return (
            (PcbSvgVisibility.isVisibleOnSide(drawing, side) &&
                PcbSvgVisibility.isRenderableBoardLayer(drawing)) ||
            (includeOppositeCopper &&
                PcbSvgVisibility.isOppositeSideCopper(drawing, side))
        )
    })
    const visibleCopperDrawings = visibleDrawings.filter((drawing) =>
        isCopperDrawing(drawing)
    )
    const visibleSilkscreenDrawings = visibleDrawings.filter(
        (drawing) => !isCopperDrawing(drawing)
    )
    const visibleTexts = renderBoardModel.texts.filter((text) => {
        return (
            PcbSvgVisibility.isVisibleOnSide(text, side) &&
            PcbSvgVisibility.isVisibleText(text) &&
            !PcbSvgVisibility.isExcludedReferenceText(text) &&
            PcbSvgVisibility.isRenderableBoardLayer(text)
        )
    })
    const visibleViaDrills = visibleDrawings.filter((drawing) => {
        return drawing.type === 'via' && drawing.drill
    })
    const semanticContext = PcbSvgSemanticMetadata.buildContext(
        renderBoardModel,
        {
            viewKind: options.viewKind || 'top-composite',
            layerView: options.layerView || null,
            includedLayerKeys: options.includedLayerKeys
        }
    )
    const rootAttributes =
        PcbSvgSemanticMetadata.rootAttributes(semanticContext)
    const renderAll = (drawings) =>
        (options.joinTracks === true ? renderJoinedDrawings : renderDrawings)(
            drawings.sort(compareDrawingOrder),
            layerStyles,
            semanticContext
        )

    return [
        `<svg xmlns="http://www.w3.org/2000/svg" class="pcb-svg" viewBox="${formatNumber(viewBounds.minX)} ${formatNumber(viewBounds.minY)} ${formatNumber(viewBounds.width)} ${formatNumber(viewBounds.height)}" role="img" aria-label="${escapeAttribute(renderBoardModel.title || renderBoardModel.fileName || 'PCB')}"${optionalAttribute(rootAttributes)}>`,
        hasMetadata
            ? PcbSvgSemanticMetadata.metadataElement(semanticContext)
            : '',
        `<g class="pcb-scene"${sceneTransformAttribute(renderBoardModel.bounds, side)}>`,
        renderBoard(renderBoardModel, viewBounds, layerStyles, semanticContext),
        renderAll(visibleCopperDrawings),
        // Above the copper, which would cover them, and below everything
        // that must stay readable.
        PcbSvgKeepoutRenderer.render(renderBoardModel, {
            side,
            includeOpposite: includeOppositeCopper,
            layerKeys: semanticContext.includedLayerKeys,
            style: layerStyles.keepouts
        }),
        renderAll(visibleSilkscreenDrawings),
        visibleTexts
            .map((text) =>
                PcbSvgTextRenderer.render(text, layerStyles, semanticContext)
            )
            .join(''),
        visiblePads
            .map((pad) => renderPad(pad, layerStyles, semanticContext))
            .join(''),
        visibleViaDrills
            .map((drawing) =>
                renderViaDrill(drawing, layerStyles, semanticContext)
            )
            .join(''),
        visiblePads
            .map((pad) => renderPadDrill(pad, layerStyles, semanticContext))
            .join(''),
        '</g>',
        '</svg>'
    ].join('')
}

/**
 * Builds a KiCad-style side transform for the whole rendered scene.
 * @param {object} bounds
 * @param {'front' | 'back'} side
 * @returns {string}
 */
function sceneTransformAttribute(bounds, side) {
    if (side !== 'back') return ''
    const center = Geometry.boundsCenter(bounds)
    return ` transform="translate(${formatNumber(center.x * 2)} 0) scale(-1 1)"`
}

/**
 * Renders board fill and outlines.
 * @param {object} board
 * @param {object} bounds
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderBoard(board, bounds, layerStyles, semanticContext) {
    const boardStyle = layerStyles.board
    const edgeStyle = layerStyles.edgeCuts
    if (!boardStyle.visible && !edgeStyle.visible) return ''

    const edgeOutline = PcbSvgBoardOutlineBuilder.build(board.outlines)
    const polygonOutlines = board.outlines.filter(
        (outline) => outline.type === 'polygon'
    )
    const fill = boardStyle.visible ? fillValue(boardStyle) : 'none'
    const fillOpacity = boardStyle.visible
        ? fillOpacityAttribute(boardStyle)
        : ''
    const stroke = edgeStyle.visible ? edgeStyle.borderColor : 'none'

    if (edgeOutline) {
        const semanticAttributes =
            PcbSvgSemanticMetadata.boardAttributes(semanticContext)
        return `<path class="pcb-board"${optionalAttribute(semanticAttributes)} d="${edgeOutline.d}" fill="${fill}"${optionalAttribute(fillOpacity)} stroke="${stroke}" stroke-width="${formatNumber(resolveStrokeWidth(edgeStyle, edgeOutline.strokeWidth))}" ${roundedStrokeAttributes} vector-effect="non-scaling-stroke"/>`
    }

    if (polygonOutlines.length === 0) {
        const semanticAttributes =
            PcbSvgSemanticMetadata.boardAttributes(semanticContext)
        return `<rect class="pcb-board"${optionalAttribute(semanticAttributes)} x="${formatNumber(bounds.minX)}" y="${formatNumber(bounds.minY)}" width="${formatNumber(bounds.width)}" height="${formatNumber(bounds.height)}" fill="${fill}"${optionalAttribute(fillOpacity)} stroke="${stroke}" stroke-width="${formatNumber(resolveStrokeWidth(edgeStyle, 0.12))}" ${roundedStrokeAttributes}/>`
    }

    return polygonOutlines
        .map((outline) => {
            const strokeWidth = Math.max(0.08, outline.strokeWidth || 0.08)
            const semanticAttributes =
                PcbSvgSemanticMetadata.boardAttributes(semanticContext)
            return `<path class="pcb-board"${optionalAttribute(semanticAttributes)} d="${pathFromPoints(outline.points, true)}" fill="${fill}"${optionalAttribute(fillOpacity)} stroke="${stroke}" stroke-width="${formatNumber(resolveStrokeWidth(edgeStyle, strokeWidth))}" ${roundedStrokeAttributes} vector-effect="non-scaling-stroke"/>`
        })
        .join('')
}

/**
 * Renders drawing primitives, one element each.
 * @param {object[]} drawings
 * @param {Record<string, object>} layerStyles
 * @param {object} semanticContext
 * @returns {string}
 */
function renderDrawings(drawings, layerStyles, semanticContext) {
    return drawings
        .map((drawing) => renderDrawing(drawing, layerStyles, semanticContext))
        .join('')
}

/**
 * Renders drawing primitives. Neighboring tracks and lines that share their
 * look, layer, net, and part become one element.
 * @param {object[]} drawings
 * @param {Record<string, object>} layerStyles
 * @param {object} semanticContext
 * @returns {string}
 */
function renderJoinedDrawings(drawings, layerStyles, semanticContext) {
    const lines = new PcbSvgJoinedLines()
    for (const drawing of drawings) {
        const attributes = lineAttributes(drawing, layerStyles, semanticContext)
        if (attributes) lines.add(attributes, drawing.start, drawing.end)
        else lines.append(renderDrawing(drawing, layerStyles, semanticContext))
    }
    return lines.toString()
}

/**
 * Builds the attributes that a track or a line without gaps may share.
 * @param {object} drawing
 * @param {Record<string, object>} layerStyles
 * @param {object} semanticContext
 * @returns {string} Attributes, empty for all other shapes.
 */
function lineAttributes(drawing, layerStyles, semanticContext) {
    if (drawing.type === 'segment') {
        return segmentAttributes(
            drawing,
            layerStyles,
            semanticContext,
            withoutKey
        )
    }
    if (
        drawing.type !== 'line' ||
        KicadPcbDashedStroke.hasGaps(drawing.strokeStyle)
    ) {
        return ''
    }

    const style = drawingStyle(drawing, layerStyles)
    return style
        ? drawingAttributes(drawing, style, semanticContext, withoutKey)
        : ''
}

/**
 * Renders a drawing primitive.
 * @param {object} drawing
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderDrawing(drawing, layerStyles, semanticContext) {
    if (drawing.type === 'segment') {
        return renderSegment(drawing, layerStyles, semanticContext)
    }

    if (drawing.type === 'via') {
        return renderVia(drawing, layerStyles, semanticContext)
    }

    if (drawing.type === 'zone') {
        return renderZone(drawing, layerStyles, semanticContext)
    }

    if (drawing.type === 'arc' && drawing.sourceType === 'arc') {
        return renderTrackArc(drawing, layerStyles, semanticContext)
    }

    const style = drawingStyle(drawing, layerStyles)
    if (!style) return ''

    const fill = drawing.fill ? style.fill : 'none'
    const fillOpacity = drawing.fill
        ? optionalAttribute(fillOpacityAttribute(style.layerStyle))
        : ''
    const base = drawingAttributes(drawing, style, semanticContext)

    const pieces = KicadPcbDashedStroke.pieces(drawing)
    if (pieces[0] !== drawing) {
        return `<path ${base} d="${pieces.map(piecePath).join(' ')}" fill="none"/>`
    }

    if (drawing.type === 'line') {
        return PcbSvgJoinedLines.single(base, drawing.start, drawing.end)
    }

    if (drawing.type === 'rect') {
        const x = Math.min(drawing.start.x, drawing.end.x)
        const y = Math.min(drawing.start.y, drawing.end.y)
        const width = Math.abs(drawing.end.x - drawing.start.x)
        const height = Math.abs(drawing.end.y - drawing.start.y)
        return `<rect ${base} x="${formatNumber(x)}" y="${formatNumber(y)}" width="${formatNumber(width)}" height="${formatNumber(height)}" fill="${fill}"${fillOpacity}/>`
    }

    if (drawing.type === 'circle') {
        return `<circle ${base} cx="${formatNumber(drawing.center.x)}" cy="${formatNumber(drawing.center.y)}" r="${formatNumber(drawing.radius)}" fill="${fill}"${fillOpacity}/>`
    }

    if (drawing.type === 'arc') {
        return `<path ${base} d="${arcPath(drawing)}" fill="none"/>`
    }

    if (drawing.type === 'curve') {
        return `<path ${base} d="${curvePath(drawing)}" fill="none"/>`
    }

    if (drawing.type === 'dimension') {
        return `<path ${base} d="${(drawing.strokes || [drawing.points]).map((points) => pathFromPoints(points, false)).join(' ')}" fill="none"/>`
    }

    if (drawing.type === 'polygon') {
        return `<path ${base} d="${pathFromPoints(drawing.points, true)}" fill="${fill}"${fillOpacity}/>`
    }

    const marks = PcbSvgObjectMarks.attributes(drawing, semanticContext)

    if (drawing.type === 'image') {
        return PcbSvgAuxiliaryRenderer.renderImagePlaceholder(
            drawing,
            style,
            marks
        )
    }

    if (drawing.type === 'barcode') {
        return PcbSvgAuxiliaryRenderer.renderBarcode(drawing, style, marks)
    }

    if (drawing.type === 'target') {
        return PcbSvgAuxiliaryRenderer.renderTarget(drawing, style, marks)
    }

    if (drawing.type === 'point') {
        return PcbSvgAuxiliaryRenderer.renderPoint(drawing, style, marks)
    }

    return ''
}

/**
 * Builds the attributes of one drawing except its geometry.
 * @param {object} drawing
 * @param {object} style Style of `drawingStyle()`.
 * @param {object} semanticContext
 * @param {Record<string, unknown>} [extra] Data attributes to add or leave out.
 * @returns {string}
 */
function drawingAttributes(drawing, style, semanticContext, extra) {
    const strokeWidth = resolveStrokeWidth(
        style.layerStyle,
        Number(drawing.strokeWidth) || 0
    )
    const stroke = drawing.fill && strokeWidth <= 0.01 ? 'none' : style.stroke
    // A page can still tell the areas that KiCad fills from drawn shapes.
    const areaClass = drawing.sourceType === 'zone' ? ' pcb-drawing--zone' : ''
    return [
        `class="pcb-drawing pcb-drawing--${style.name}${areaClass}"`,
        ...drawingMetadataAttributeList(drawing),
        PcbSvgSemanticMetadata.primitiveAttributes(
            drawing,
            'drawing',
            semanticContext,
            { ...PcbSvgObjectMarks.ofCopper(style, drawing.fill), ...extra }
        ),
        ...componentAttributeList(drawing.ownerId),
        `stroke="${stroke}"`,
        `stroke-width="${formatNumber(strokeWidth)}"`,
        roundedStrokeAttributes
    ].join(' ')
}

/**
 * Converts one line or arc of a dashed shape to SVG path syntax.
 * @param {object} piece Line or arc.
 * @returns {string}
 */
function piecePath(piece) {
    return piece.type === 'arc'
        ? arcPath(piece)
        : pathFromPoints([piece.start, piece.end], false)
}

/**
 * Renders one copper track segment.
 * @param {object} segment
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderSegment(segment, layerStyles, semanticContext) {
    const attributes = segmentAttributes(segment, layerStyles, semanticContext)
    return attributes
        ? PcbSvgJoinedLines.single(attributes, segment.start, segment.end)
        : ''
}

/**
 * Builds the attributes of one track segment except its ends.
 * @param {object} segment
 * @param {Record<string, object>} layerStyles
 * @param {object} semanticContext
 * @param {Record<string, unknown>} [extra] Data attributes to add or leave out.
 * @returns {string} Attributes, empty for an invisible track.
 */
function segmentAttributes(segment, layerStyles, semanticContext, extra) {
    const style = layerStyles.traces
    if (!style.visible) return ''

    const metadata = [
        ...drawingMetadataAttributeList(segment),
        PcbSvgSemanticMetadata.primitiveAttributes(
            segment,
            'track',
            semanticContext,
            extra
        )
    ].join(' ')
    const strokeWidth = resolveStrokeWidth(
        style,
        Math.max(segment.strokeWidth || 0.2, 0.06)
    )
    return `class="pcb-segment"${optionalAttribute(metadata)} stroke="${style.borderColor}" stroke-width="${formatNumber(strokeWidth)}" ${roundedStrokeAttributes}`
}

/**
 * Renders one routed copper track arc.
 * @param {object} arc
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderTrackArc(arc, layerStyles, semanticContext) {
    const style = layerStyles.traces
    if (!style.visible) return ''

    const metadata = [
        ...drawingMetadataAttributeList(arc),
        PcbSvgSemanticMetadata.primitiveAttributes(arc, 'arc', semanticContext)
    ].join(' ')
    const strokeWidth = resolveStrokeWidth(
        style,
        Math.max(arc.strokeWidth || 0.2, 0.06)
    )
    return `<path class="pcb-arc"${optionalAttribute(metadata)} stroke="${style.borderColor}" stroke-width="${formatNumber(strokeWidth)}" ${roundedStrokeAttributes} d="${arcPath(arc)}" fill="none"/>`
}

/**
 * Renders one copper via.
 * @param {object} via
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderVia(via, layerStyles, semanticContext) {
    const style = layerStyles.vias
    if (!style.visible) return ''

    const metadata = [
        ...drawingMetadataAttributeList(via),
        PcbSvgSemanticMetadata.primitiveAttributes(via, 'via', semanticContext)
    ].join(' ')
    return `<circle class="pcb-via"${optionalAttribute(metadata)} cx="${formatNumber(via.x)}" cy="${formatNumber(via.y)}" r="${formatNumber(via.size / 2)}" fill="${fillValue(style)}"${optionalAttribute(fillOpacityAttribute(style))} stroke="${style.borderColor}" stroke-width="${formatNumber(resolveStrokeWidth(style, 0.06))}" vector-effect="non-scaling-stroke"/>`
}

/**
 * Renders one via drill as a physical board cutout.
 * @param {object} via
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderViaDrill(via, layerStyles, semanticContext) {
    const style = layerStyles.drills
    if (!style.visible) return ''

    const metadata = [
        ...drawingMetadataAttributeList(via),
        PcbSvgSemanticMetadata.primitiveAttributes(
            via,
            'via-hole',
            semanticContext,
            {
                'data-hole-owner': 'via',
                'data-hole-kind': 'via',
                'data-drill-render-state': 'open'
            }
        )
    ].join(' ')
    return `<circle class="pcb-via-drill"${optionalAttribute(metadata)} cx="${formatNumber(via.x)}" cy="${formatNumber(via.y)}" r="${formatNumber(via.drill / 2)}" fill="${fillValue(style)}"${optionalAttribute(fillOpacityAttribute(style))}${strokeAttributes(style, 0)}/>`
}

/**
 * Renders one filled copper zone.
 * @param {object} zone
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderZone(zone, layerStyles, semanticContext) {
    const style = layerStyles.zones
    if (!style.visible) return ''

    const metadata = [
        ...drawingMetadataAttributeList(zone),
        PcbSvgSemanticMetadata.primitiveAttributes(
            zone,
            'zone',
            semanticContext
        )
    ].join(' ')
    const contours =
        Array.isArray(zone.contours) && zone.contours.length > 0
            ? zone.contours
            : [zone.points || []]
    const fillRule = contours.length > 1 ? ' fill-rule="evenodd"' : ''
    return `<path class="pcb-zone"${optionalAttribute(metadata)} d="${pathFromContours(contours)}" fill="${fillValue(style)}"${optionalAttribute(fillOpacityAttribute(style))}${fillRule}${strokeAttributes(style, 0)}/>`
}

/**
 * Renders one pad.
 * @param {object} pad
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderPad(pad, layerStyles, semanticContext) {
    const style = layerStyles.pads
    if (!style.visible) return ''

    const attributes = [
        'class="pcb-pad"',
        ...padMetadataAttributeList(pad),
        PcbSvgSemanticMetadata.primitiveAttributes(pad, 'pad', semanticContext),
        ...componentAttributeList(pad.footprintId),
        `fill="${fillValue(style)}"`,
        fillOpacityAttribute(style),
        `stroke="${style.borderColor}"`,
        `stroke-width="${formatNumber(resolvePadStrokeWidth(pad, style))}"`,
        'vector-effect="non-scaling-stroke"'
    ]
        .filter(Boolean)
        .join(' ')
    return PcbSvgPadShapeRenderer.renderPadShape(pad, attributes)
}

/**
 * Renders one pad drill as a physical board cutout.
 * @param {object} pad
 * @param {Record<string, object>} layerStyles
 * @returns {string}
 */
function renderPadDrill(pad, layerStyles, semanticContext) {
    if (!pad.drill) return ''
    const style = layerStyles.drills
    if (!style.visible) return ''

    const metadata = [
        ...padMetadataAttributeList(pad),
        PcbSvgSemanticMetadata.primitiveAttributes(
            pad,
            'pad-hole',
            semanticContext,
            {
                'data-hole-owner': 'pad',
                'data-hole-kind': 'pad',
                'data-drill-render-state': 'open'
            }
        ),
        ...componentAttributeList(pad.footprintId)
    ].join(' ')
    const attributes = [
        'class="pcb-pad-drill"',
        metadata,
        `fill="${fillValue(style)}"`,
        fillOpacityAttribute(style),
        strokeAttributes(style, 0.08).trim(),
        'vector-effect="non-scaling-stroke"'
    ]
        .filter(Boolean)
        .join(' ')
    return PcbSvgPadShapeRenderer.renderPadDrillShape(pad, attributes)
}

/**
 * Resolves automatic pad outline width without swallowing very thin SMD pads.
 * @param {{ width?: number, height?: number }} pad
 * @param {{ borderWidth?: number | null }} style
 * @returns {number}
 */
function resolvePadStrokeWidth(pad, style) {
    const requested = resolveStrokeWidth(style, defaultPadStrokeWidth)
    if (requested > defaultPadStrokeWidth) return requested

    const minDimension = Math.min(
        Math.max(Number(pad.width) || 0, 0),
        Math.max(Number(pad.height) || 0, 0)
    )
    if (minDimension <= 0) return requested

    return Math.min(requested, minDimension * 0.2)
}

/**
 * Builds optional stroke attributes for shapes with configurable borders.
 * @param {{ borderColor: string, borderWidth?: number | null }} style
 * @param {number} fallbackWidth
 * @returns {string}
 */
function strokeAttributes(style, fallbackWidth) {
    const strokeWidth = resolveStrokeWidth(style, fallbackWidth)
    if (strokeWidth <= 0) return ' stroke="none"'

    return ` stroke="${style.borderColor}" stroke-width="${formatNumber(strokeWidth)}" ${roundedStrokeAttributes}`
}

/**
 * Resolves SVG fill output for a layer style.
 * @param {{ fillColor: string }} style
 * @returns {string}
 */
function fillValue(style) {
    return style.fillColor
}

/**
 * Resolves SVG fill-opacity output for a layer style.
 * @param {{ fillOpacity?: number }} style
 * @returns {string}
 */
function fillOpacityAttribute(style) {
    const opacity = Number(style.fillOpacity)
    if (!Number.isFinite(opacity) || opacity >= 1) return ''

    return `fill-opacity="${formatNumber(Math.max(0, opacity))}"`
}

/**
 * Adds a leading space to an optional SVG attribute.
 * @param {string} attribute
 * @returns {string}
 */
function optionalAttribute(attribute) {
    return attribute ? ' ' + attribute : ''
}

/**
 * Returns drawing style by material.
 * @param {object} drawing
 * @param {Record<string, object>} layerStyles
 * @returns {{ name: string, stroke: string, fill: string, layerStyle: object } | null}
 */
function drawingStyle(drawing, layerStyles) {
    if (isCopperDrawing(drawing)) {
        const layerStyle = drawing.fill ? layerStyles.zones : layerStyles.traces
        if (!layerStyle.visible) return null

        return {
            name: 'copper',
            stroke: layerStyle.borderColor,
            fill: fillValue(layerStyle),
            layerStyle
        }
    }

    const layerStyle = layerStyles.silkscreen
    if (!layerStyle.visible) return null

    return {
        name: 'silk',
        stroke: layerStyle.borderColor,
        fill: fillValue(layerStyle),
        layerStyle
    }
}

/**
 * Checks whether one drawing belongs to a copper visual pass.
 * @param {object} drawing Drawing primitive.
 * @returns {boolean}
 */
function isCopperDrawing(drawing) {
    return (
        drawing.material === 'copper' ||
        String(drawing.layer || '')
            .split(',')
            .some((layer) => layer.trim().endsWith('.Cu'))
    )
}

/**
 * Sorts zones below tracks within each drawing pass.
 * @param {object} first
 * @param {object} second
 * @returns {number}
 */
function compareDrawingOrder(first, second) {
    return drawingOrder(first) - drawingOrder(second)
}

/**
 * Resolves drawing order.
 * @param {object} drawing
 * @returns {number}
 */
function drawingOrder(drawing) {
    if (drawing.type === 'zone') return 0
    if (drawing.type === 'segment') return 1
    if (drawing.type === 'via') return 2
    return 3
}

/**
 * Formats a number for compact SVG output.
 * @param {number} value
 * @returns {string}
 */
function formatNumber(value) {
    return SvgTextFormat.number(value, 4)
}

/**
 * Escapes text content.
 * @param {unknown} value
 * @returns {string}
 */
function escapeText(value) {
    return SvgTextFormat.text(value)
}

/**
 * Escapes attribute values.
 * @param {unknown} value
 * @returns {string}
 */
function escapeAttribute(value) {
    return SvgTextFormat.attribute(value)
}
