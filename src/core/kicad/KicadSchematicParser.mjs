// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { groupSchematicBomRows } from './KicadBomUtils.mjs'
import { KicadHideFlag } from './KicadHideFlag.mjs'
import { KicadSchematicDanglingEndpointMarker } from './KicadSchematicDanglingEndpointMarker.mjs'
import { symbolPropertyTextRotation } from './KicadSchematicFieldRotation.mjs'
import { KicadSchematicGraphicParser } from './KicadSchematicGraphicParser.mjs'
import { KicadSchematicStyleParser } from './KicadSchematicStyleParser.mjs'
import { KicadSchematicNetBuilder } from './KicadSchematicNetBuilder.mjs'
import { KicadSchematicSymbolParser } from './KicadSchematicSymbolParser.mjs'
import { KicadSchematicSymbolTextBuilder } from './KicadSchematicSymbolTextBuilder.mjs'
import { KicadSymbolSettings } from './KicadSymbolSettings.mjs'
import { KicadTextFont } from './KicadTextFont.mjs'
import { NormalizedModelSchema } from './NormalizedModelSchema.mjs'
import { SchematicSidecarBuilder } from './SchematicSidecarBuilder.mjs'
import { SExpressionParser } from './SExpressionParser.mjs'

// Shares of the time that the text of a sheet, its symbols, and its nets take.
const TEXT_SHARE = 0.2
const SYMBOL_SHARE = 0.48
const NET_SHARE = 0.18

const defaultInkColor = '#1f2430'
const defaultAccentColor = '#0f6b7a'
// KiCad writes the name and the file of a hierarchical sheet as `Sheetname`
// and `Sheetfile`. Files of older versions write `Sheet name` and `Sheet file`.
const SHEET_NAME_FIELDS = ['Sheetname', 'Sheet name']
const SHEET_FILE_FIELDS = ['Sheetfile', 'Sheet file']

/**
 * Parses KiCad schematic S-expressions into ECAD Forge schematic models.
 */
export class KicadSchematicParser {
    /**
     * Parses one KiCad schematic source string.
     * @param {string} source KiCad schematic source.
     * @param {{ fileName?: string }} [options] Parser options.
     * @returns {object}
     */
    static parse(source, options = {}) {
        const root = WorkProgress.part(TEXT_SHARE, () =>
            SExpressionParser.parse(source)
        )
        if (!isNode(root, 'kicad_sch')) {
            throw new Error('Expected kicad_sch root')
        }

        const fileName = String(options.fileName || '')
        const sheet = parseSheetMetadata(root)
        const librarySymbols = parseLibrarySymbols(child(root, 'lib_symbols'))
        const graphicItems = KicadSchematicGraphicParser.parse(root)
        const wires = parseLineNodes(root, 'wire', false)
        const buses = parseLineNodes(root, 'bus', true)
        const labels = [
            ...parseLabels(root, 'label', 'local'),
            ...parseLabels(root, 'global_label', 'global'),
            ...parseLabels(root, 'hierarchical_label', 'hierarchical')
        ]
        const junctions = children(root, 'junction').map(parseJunction)
        const explicitCrosses = children(root, 'no_connect').map(parseNoConnect)
        const sheets = children(root, 'sheet').map((node, index) =>
            parseHierarchicalSheet(node, index)
        )
        const symbolNodes = children(root, 'symbol')
        const symbols = WorkProgress.part(
            SYMBOL_SHARE,
            () =>
                symbolNodes.map((node, index) => {
                    const symbol = parseSchematicSymbol(
                        node,
                        index,
                        librarySymbols
                    )
                    WorkProgress.count(index + 1, symbolNodes.length)
                    return symbol
                }),
            'project'
        )
        const symbolPrimitives = symbols.map((symbol) => symbol.primitives)
        const components = symbols.flatMap((symbol) => symbol.component)
        const pins = symbols.flatMap((symbol) => symbol.pins)
        const crosses = mergeNoConnectCrosses(
            explicitCrosses,
            noConnectCrossesFromPins(pins)
        )
        const propertyTexts = symbols.flatMap((symbol) => symbol.texts)
        const lines = [
            ...wires,
            ...buses,
            ...graphicItems.lines,
            ...symbolPrimitives.flatMap((primitive) => primitive.lines)
        ]
        const texts = [
            ...labels.map((label) => label.text),
            ...graphicItems.graphicalTexts,
            ...propertyTexts,
            ...symbols.flatMap((symbol) => symbol.drawingTexts)
        ]
        const rectangles = [
            ...graphicItems.rectangles,
            ...symbolPrimitives.flatMap((primitive) => primitive.rectangles)
        ]
        const ellipses = [
            ...graphicItems.ellipses,
            ...symbolPrimitives.flatMap((primitive) => primitive.ellipses)
        ]
        const arcs = [
            ...graphicItems.arcs,
            ...symbolPrimitives.flatMap((primitive) => primitive.arcs)
        ]
        const polygons = [
            ...graphicItems.polygons,
            ...symbolPrimitives.flatMap((primitive) => primitive.polygons)
        ]
        const beziers = [
            ...graphicItems.beziers,
            ...symbolPrimitives.flatMap((primitive) => primitive.beziers)
        ]
        const sheetSymbols = sheets.map((entry) => entry.symbol)
        const sheetEntries = sheets.flatMap((entry) => entry.entries)
        const { nets, diagnostics: netDiagnostics } = WorkProgress.part(
            NET_SHARE,
            () =>
                KicadSchematicNetBuilder.build({
                    lines,
                    texts,
                    components,
                    pins,
                    crosses,
                    junctions,
                    sheetEntries
                })
        )
        KicadSchematicDanglingEndpointMarker.markPins(pins, {
            nets,
            crosses,
            texts
        })
        const bom = groupSchematicBomRows(components)
        const diagnostics = [
            {
                severity: 'info',
                message:
                    'Recovered ' +
                    components.length +
                    ' KiCad schematic symbols.'
            },
            ...symbols.flatMap((symbol) => symbol.diagnostics),
            ...netDiagnostics
        ]

        const document = NormalizedModelSchema.attach({
            sourceFormat: 'kicad',
            kind: 'schematic',
            fileType: 'kicad_sch',
            fileName,
            summary: {
                title: sheet.title || stripExtension(fileName),
                componentCount: components.length,
                lineCount: lines.filter((line) => !line.ownerIndex).length,
                textCount: texts.length,
                bomRowCount: bom.length
            },
            diagnostics,
            schematic: {
                sheet,
                lines,
                polygons,
                rectangles,
                regions: graphicItems.regions,
                ellipses,
                arcs,
                beziers,
                directives: graphicItems.directives,
                texts,
                components,
                pins,
                ports: [],
                crosses,
                sheetSymbols,
                sheetEntries,
                junctions,
                busEntries: graphicItems.busEntries,
                busAliases: graphicItems.busAliases,
                textBoxes: graphicItems.textBoxes,
                tables: graphicItems.tables,
                images: graphicItems.images,
                sheetInstances: graphicItems.sheetInstances,
                symbolInstances: graphicItems.symbolInstances,
                embeddedFonts: graphicItems.embeddedFonts,
                embeddedFiles: graphicItems.embeddedFiles,
                nets,
                kicadAst: root
            },
            bom
        })
        SchematicSidecarBuilder.attach(document.schematic)
        return document
    }
}

/**
 * Parses page and title metadata.
 * @param {Array} root Schematic root.
 * @returns {object}
 */
function parseSheetMetadata(root) {
    const paper = textValue(child(root, 'paper')) || 'A4'
    const titleBlock = child(root, 'title_block')
    const size = pageSizeForPaper(paper)
    const zones = drawingSheetZonesForPaper(paper)
    const comments = parseTitleBlockComments(titleBlock)
    return {
        width: size.width,
        height: size.height,
        sourceWidth: size.width,
        sourceHeight: size.height,
        paperSize: paper,
        visibleGrid: 2.54,
        snapGrid: 1.27,
        borderOn: true,
        titleBlockOn: true,
        marginWidth: 10,
        xZones: zones.x,
        yZones: zones.y,
        fonts: {},
        title: textValue(child(titleBlock, 'title')) || '',
        titleBlock: {
            title: textValue(child(titleBlock, 'title')) || '',
            revision: textValue(child(titleBlock, 'rev')) || '',
            documentNumber: textValue(child(titleBlock, 'company')) || '',
            sheetNumber: '',
            sheetTotal: '',
            date: textValue(child(titleBlock, 'date')) || '',
            drawnBy: comments.get('1') || '',
            comments: Object.fromEntries(comments)
        }
    }
}

/**
 * Parses KiCad title-block comments by index.
 * @param {Array | undefined} titleBlock Title block node.
 * @returns {Map<string, string>}
 */
function parseTitleBlockComments(titleBlock) {
    const comments = new Map()
    for (const entry of children(titleBlock, 'comment')) {
        comments.set(String(entry[1] || ''), String(entry[2] || ''))
    }
    return comments
}

/**
 * Resolves a KiCad paper name to millimeter dimensions.
 * @param {string} paper Paper token.
 * @returns {{ width: number, height: number }}
 */
function pageSizeForPaper(paper) {
    const normalized = String(paper || '').toUpperCase()
    const sizes = {
        A5: { width: 210, height: 148 },
        A4: { width: 297, height: 210 },
        A3: { width: 420, height: 297 },
        A2: { width: 594, height: 420 },
        A1: { width: 841, height: 594 },
        A0: { width: 1189, height: 841 },
        LETTER: { width: 279.4, height: 215.9 },
        LEGAL: { width: 355.6, height: 215.9 }
    }
    return sizes[normalized] || sizes.A4
}

/**
 * Resolves KiCad's default drawing sheet zone counts for one paper size.
 * @param {string} paper Paper token.
 * @returns {{ x: number, y: number }}
 */
function drawingSheetZonesForPaper(paper) {
    const normalized = String(paper || '').toUpperCase()
    const zones = {
        A5: { x: 4, y: 4 },
        A4: { x: 6, y: 4 },
        A3: { x: 8, y: 6 },
        A2: { x: 12, y: 8 },
        A1: { x: 16, y: 12 },
        A0: { x: 24, y: 16 },
        LETTER: { x: 6, y: 4 },
        LEGAL: { x: 8, y: 4 }
    }
    return zones[normalized] || zones.A4
}

/**
 * Parses embedded schematic library symbols by library id.
 * @param {Array | undefined} node lib_symbols node.
 * @returns {Map<string, Array>}
 */
function parseLibrarySymbols(node) {
    const symbols = new Map()
    for (const symbol of children(node, 'symbol')) {
        symbols.set(String(symbol[1] || ''), symbol)
    }
    return symbols
}

/**
 * Parses wire or bus nodes into line segments.
 * @param {Array} root Schematic root.
 * @param {string} name Node name.
 * @param {boolean} isBus Whether parsed lines are buses.
 * @returns {object[]}
 */
function parseLineNodes(root, name, isBus) {
    return children(root, name).flatMap((node, nodeIndex) => {
        const points = parsePoints(child(node, 'pts'))
        const width = KicadSchematicStyleParser.strokeWidth(node, 0.15)
        const strokeFields = KicadSchematicStyleParser.strokeFields(node)
        const lines = []
        for (let index = 0; index < points.length - 1; index += 1) {
            lines.push({
                x1: points[index].x,
                y1: points[index].y,
                x2: points[index + 1].x,
                y2: points[index + 1].y,
                color: isBus ? defaultAccentColor : defaultInkColor,
                width,
                ...strokeFields,
                isBus,
                sourceType: name,
                renderOrder: nodeIndex * 100 + index
            })
        }
        return lines
    })
}

/**
 * Parses label-like schematic nodes.
 * @param {Array} root Schematic root.
 * @param {string} nodeName Label node name.
 * @param {string} labelKind Logical label kind.
 * @returns {{ text: object, kind: string }[]}
 */
function parseLabels(root, nodeName, labelKind) {
    return children(root, nodeName).map((node, index) => {
        const at = parseAt(child(node, 'at'))
        const font = parseTextFont(node)
        const text = {
            x: at.x,
            y: at.y,
            text: String(node[1] || ''),
            value: String(node[1] || ''),
            color: defaultInkColor,
            recordType: '25',
            labelKind,
            shape: textValue(child(node, 'shape')) || '',
            fontSize: font.size,
            font,
            rotation: at.rotation,
            anchor:
                font.hAlign === 'right'
                    ? 'end'
                    : font.hAlign === 'center'
                      ? 'middle'
                      : 'start',
            vAlign: font.vAlign,
            renderOrder: index
        }
        return { text, kind: labelKind }
    })
}

/**
 * Parses one junction node.
 * @param {Array} node Junction node.
 * @returns {object}
 */
function parseJunction(node) {
    const at = parseAt(child(node, 'at'))
    return {
        x: at.x,
        y: at.y,
        diameter: numberValue(child(node, 'diameter')?.[1], 0.9),
        color: defaultInkColor
    }
}

/**
 * Parses one no-connect marker.
 * @param {Array} node No-connect node.
 * @returns {object}
 */
function parseNoConnect(node) {
    const at = parseAt(child(node, 'at'))
    return {
        x: at.x,
        y: at.y,
        size: 1.5,
        color: defaultAccentColor
    }
}

/**
 * Combines explicit schematic no-connect markers with library pin markers.
 * @param {object[]} explicitCrosses Markers declared as schematic no_connect nodes.
 * @param {object[]} pinCrosses Markers synthesized from no-connect pins.
 * @returns {object[]}
 */
function mergeNoConnectCrosses(explicitCrosses, pinCrosses) {
    const seen = new Set()
    const merged = []
    for (const cross of [...explicitCrosses, ...pinCrosses]) {
        const key = noConnectCrossKey(cross)
        if (seen.has(key)) continue
        seen.add(key)
        merged.push(cross)
    }
    return merged
}

/**
 * Builds no-connect markers for visible library pins declared as no_connect.
 * @param {object[]} pins Parsed symbol pins.
 * @returns {object[]}
 */
function noConnectCrossesFromPins(pins) {
    return pins
        .filter((pin) => {
            return (
                pin.visible !== false &&
                String(pin.electricalType || '') === 'no_connect'
            )
        })
        .map(noConnectCrossFromPin)
}

/**
 * Builds a no-connect marker at one pin's external connection point.
 * @param {object} pin Parsed symbol pin.
 * @returns {object}
 */
function noConnectCrossFromPin(pin) {
    const point = pinConnectionPoint(pin)
    return {
        x: point.x,
        y: point.y,
        size: 1.5,
        color: defaultAccentColor,
        ownerIndex: pin.ownerIndex,
        sourceType: 'pin_no_connect',
        pinDesignator: pin.designator || ''
    }
}

/**
 * Resolves the external connection point for a parsed schematic pin.
 * @param {object} pin Parsed pin.
 * @returns {{ x: number, y: number }}
 */
function pinConnectionPoint(pin) {
    const x = numberValue(pin.x, 0)
    const y = numberValue(pin.y, 0)
    const length = numberValue(pin.length, 0)
    if (pin.orientation === 'left') return { x: x - length, y }
    if (pin.orientation === 'right') return { x: x + length, y }
    if (pin.orientation === 'top') return { x, y: y - length }
    return { x, y: y + length }
}

/**
 * Builds a coordinate key for no-connect marker de-duplication.
 * @param {object} cross No-connect marker.
 * @returns {string}
 */
function noConnectCrossKey(cross) {
    return `${numberValue(cross.x, 0).toFixed(4)}:${numberValue(cross.y, 0).toFixed(4)}`
}

/**
 * Parses a hierarchical sheet node.
 * @param {Array} node Sheet node.
 * @param {number} index Sheet index.
 * @returns {{ symbol: object, entries: object[] }}
 */
function parseHierarchicalSheet(node, index) {
    const at = parseAt(child(node, 'at'))
    const size = child(node, 'size') || ['size', 20, 12]
    const properties = parseProperties(node)
    const sheetFile = sheetField(properties, SHEET_FILE_FIELDS)?.value || ''
    const sheetName =
        sheetField(properties, SHEET_NAME_FIELDS)?.value || `Sheet ${index + 1}`
    const ownerIndex = textValue(child(node, 'uuid')) || `sheet:${index}`
    const symbol = {
        x: at.x,
        y: at.y,
        width: numberValue(size[1], 20),
        height: numberValue(size[2], 12),
        lineWidth: KicadSchematicStyleParser.strokeWidth(node, 0.15),
        name: sheetName,
        fileName: sheetFile,
        ownerIndex,
        color: defaultInkColor,
        fill: '#f8fafc'
    }
    const entries = children(node, 'pin').map((pinNode, pinIndex) => {
        const pinAt = parseAt(child(pinNode, 'at'))
        return {
            x: pinAt.x,
            y: pinAt.y,
            name: String(pinNode[1] || ''),
            side: sheetEntrySide(pinAt, symbol),
            sheetFile,
            sheetName,
            ownerIndex,
            kind: String(pinNode[2] || ''),
            id:
                textValue(child(pinNode, 'uuid')) ||
                `${ownerIndex}:pin:${pinIndex}`
        }
    })
    return { symbol, entries }
}

/**
 * Finds one field of a hierarchical sheet. KiCad compares the names of these
 * fields without regard to letter case.
 * @param {Map<string, object>} properties Sheet properties.
 * @param {string[]} names Names of the field.
 * @returns {object | undefined}
 */
function sheetField(properties, names) {
    const wanted = new Set(names.map((name) => name.toLowerCase()))
    for (const [name, property] of properties) {
        if (wanted.has(name.toLowerCase())) return property
    }
    return undefined
}

/**
 * Resolves a sheet pin side from placement.
 * @param {{ x: number, y: number }} pinAt Pin position.
 * @param {{ x: number, y: number, width: number, height: number }} sheet Sheet.
 * @returns {string}
 */
function sheetEntrySide(pinAt, sheet) {
    const leftDistance = Math.abs(pinAt.x - sheet.x)
    const rightDistance = Math.abs(pinAt.x - (sheet.x + sheet.width))
    const topDistance = Math.abs(pinAt.y - sheet.y)
    const bottomDistance = Math.abs(pinAt.y - (sheet.y + sheet.height))
    const min = Math.min(
        leftDistance,
        rightDistance,
        topDistance,
        bottomDistance
    )
    if (min === leftDistance) return 'left'
    if (min === rightDistance) return 'right'
    if (min === topDistance) return 'top'
    return 'bottom'
}

/**
 * Parses one placed schematic symbol.
 * @param {Array} node Symbol instance node.
 * @param {number} index Symbol index.
 * @param {Map<string, Array>} librarySymbols Embedded symbols.
 * @returns {object}
 */
function parseSchematicSymbol(node, index, librarySymbols) {
    const libId = symbolLibId(node)
    const libName = symbolLibName(node)
    const at = parseAt(child(node, 'at'))
    const uuid = textValue(child(node, 'uuid')) || `symbol:${index}`
    const properties = parseProperties(node)
    const designator = properties.get('Reference')?.value || `U${index + 1}`
    const value = properties.get('Value')?.value || ''
    const footprint = properties.get('Footprint')?.value || ''
    const librarySymbol = resolveLibrarySymbol(librarySymbols, libId, libName)
    const unit = numberValue(child(node, 'unit')?.[1], 1)
    const convert = numberValue(
        child(node, 'convert')?.[1] || child(node, 'body_style')?.[1],
        1
    )
    const mirror = textValue(child(node, 'mirror'))
    const diagnostics = []
    if (!librarySymbol) {
        diagnostics.push({
            severity: 'warning',
            message: 'Embedded library symbol was not found for ' + libId + '.'
        })
    }

    const transform = {
        x: at.x,
        y: at.y,
        rotation: at.rotation,
        mirror
    }
    const selection = { unit, convert }
    const powerSymbol = isPowerSymbol(librarySymbol, libId)
    const primitives = KicadSchematicSymbolParser.parsePrimitives(
        librarySymbol,
        uuid,
        transform,
        selection
    )
    const pins = KicadSchematicSymbolParser.parsePins(
        librarySymbol,
        uuid,
        {
            ...transform,
            endpointVisible: hasConnectorPinEndpointMarkers(libId)
        },
        selection
    ).map((pin) => ({
        ...pin,
        symbolKind: powerSymbol ? 'power' : ''
    }))
    const texts = parseSymbolPropertyTexts(properties, uuid, {
        x: at.x,
        y: at.y,
        mirror,
        rotation: at.rotation,
        powerSymbol,
        powerFlag: powerSymbol && isPowerFlag(pins)
    })
    const drawingTexts = KicadSchematicSymbolTextBuilder.rows(
        librarySymbol,
        uuid,
        transform,
        selection,
        [...properties].map(([name, property]) => [name, property.value])
    )
    const component = {
        ownerIndex: uuid,
        designator,
        value,
        x: at.x,
        y: at.y,
        source: libId,
        pattern: footprint || libId,
        description: value,
        footprint,
        properties: partProperties(properties),
        settings: KicadSymbolSettings.ofPlacedSymbol(node, librarySymbol),
        unit,
        convert,
        mirror,
        symbolKind: powerSymbol ? 'power' : '',
        excludeFromBom: hasChild(node, 'exclude_from_bom')
    }

    return {
        component: component.excludeFromBom ? [] : [component],
        diagnostics,
        pins,
        primitives,
        texts,
        drawingTexts
    }
}

/**
 * Resolves an embedded library symbol for a placed schematic symbol.
 * @param {Map<string, Array>} librarySymbols Embedded symbols.
 * @param {string} libId Public symbol library id.
 * @param {string} libName Embedded symbol node alias.
 * @returns {Array | undefined}
 */
function resolveLibrarySymbol(librarySymbols, libId, libName) {
    return (
        (libName ? librarySymbols.get(libName) : undefined) ||
        librarySymbols.get(libId)
    )
}

/**
 * Resolves a symbol library id from current and legacy schematic syntax.
 * @param {Array} node Symbol node.
 * @returns {string}
 */
function symbolLibId(node) {
    const libId = textValue(child(node, 'lib_id'))
    if (libId) return libId

    return Array.isArray(node[1]) ? '' : String(node[1] || '')
}

/**
 * Resolves the embedded library symbol name from current schematic syntax.
 * @param {Array} node Symbol node.
 * @returns {string}
 */
function symbolLibName(node) {
    return textValue(child(node, 'lib_name'))
}

/**
 * Checks whether a placed symbol is a KiCad power symbol.
 * @param {Array | undefined} librarySymbol Library symbol node.
 * @param {string} libId Library id.
 * @returns {boolean}
 */
function isPowerSymbol(librarySymbol, libId) {
    return (
        String(libId || '').startsWith('power:') ||
        hasChild(librarySymbol, 'power')
    )
}

/**
 * Checks whether a power symbol only tells that its net is powered. Such a
 * flag has no power input pin, and its value does not name the net.
 * @param {object[]} pins Pins of the power symbol.
 * @returns {boolean}
 */
function isPowerFlag(pins) {
    return (
        pins.length > 0 &&
        !pins.some((pin) => pin.electricalType === 'power_in')
    )
}

/**
 * Checks whether a symbol family displays circular connector pin endpoints.
 * @param {string} libId Symbol library id.
 * @returns {boolean}
 */
function hasConnectorPinEndpointMarkers(libId) {
    return /^Connector_Generic:Conn_/u.test(String(libId || ''))
}

/**
 * Parses visible symbol property text.
 * @param {Map<string, object>} properties Symbol properties.
 * @param {string} ownerIndex Symbol owner id.
 * @param {{ x?: number, y?: number, mirror?: string, rotation?: number, powerSymbol?: boolean, powerFlag?: boolean }} transform Symbol placement transform.
 * @returns {object[]}
 */
function parseSymbolPropertyTexts(properties, ownerIndex, transform = {}) {
    return [...properties.entries()]
        .filter(([, property]) => property.visible)
        .map(([name, property]) => ({
            x: property.x,
            y: property.y,
            text: property.value,
            value: property.value,
            ownerIndex,
            propertyName: name,
            color: defaultInkColor,
            ...(property.color ? { strokeColor: property.color } : {}),
            fontSize: property.fontSize,
            font: property.font,
            rotation: symbolPropertyTextRotation(property, transform),
            anchor: mirrorTextAnchor(property.anchor, transform.mirror),
            vAlign: mirrorTextVAlign(property.vAlign, transform.mirror),
            symbolField: {
                symbolX: numberValue(transform.x, 0),
                symbolY: numberValue(transform.y, 0),
                symbolRotation: numberValue(transform.rotation, 0),
                symbolMirror: transform.mirror || '',
                textRotation: numberValue(property.rotation, 0),
                hAlign: property.font.hAlign,
                vAlign: property.font.vAlign
            },
            symbolKind: transform.powerSymbol ? 'power' : '',
            ...(transform.powerFlag ? { powerFlag: true } : {})
        }))
}

/**
 * Mirrors horizontal text justification for mirrored symbols.
 * @param {string} anchor SVG anchor.
 * @param {string | undefined} mirror KiCad mirror axis.
 * @returns {string}
 */
function mirrorTextAnchor(anchor, mirror) {
    if (mirror !== 'y') return anchor
    if (anchor === 'start') return 'end'
    if (anchor === 'end') return 'start'
    return anchor
}

/**
 * Mirrors vertical text justification for mirrored symbols.
 * @param {string} vAlign Vertical alignment.
 * @param {string | undefined} mirror KiCad mirror axis.
 * @returns {string}
 */
function mirrorTextVAlign(vAlign, mirror) {
    if (mirror !== 'x') return vAlign
    if (vAlign === 'top') return 'bottom'
    if (vAlign === 'bottom') return 'top'
    return vAlign
}

/**
 * Returns the properties that describe the part of a placed symbol, hidden or
 * not. KiCad draws private fields but keeps them out of its netlist and BOM.
 * @param {Map<string, object>} properties Symbol properties.
 * @returns {Record<string, string>} Values by property name.
 */
function partProperties(properties) {
    return Object.fromEntries(
        [...properties]
            .filter(([name, property]) => name && !property.isPrivate)
            .map(([name, property]) => [name, property.value])
    )
}

/**
 * Parses property nodes by name. The name of a private field follows the word
 * `private`, so the value of such a field is one place further back.
 * @param {Array} node Parent node.
 * @returns {Map<string, object>}
 */
function parseProperties(node) {
    const properties = new Map()
    for (const property of children(node, 'property')) {
        const isPrivate =
            property[1] === 'private' && typeof property[3] === 'string'
        const [name, value] = property.slice(isPrivate ? 2 : 1)
        const at = parseAt(child(property, 'at'))
        const hAlign = propertyTextHAlign(property)
        const font = { ...parseTextFont(property), hAlign }
        properties.set(String(name || ''), {
            value: String(value || ''),
            isPrivate,
            x: at.x,
            y: at.y,
            rotation: at.rotation,
            fontSize: font.size,
            font,
            color: KicadSchematicStyleParser.fontColor(property),
            anchor:
                hAlign === 'right'
                    ? 'end'
                    : hAlign === 'left'
                      ? 'start'
                      : 'middle',
            vAlign: font.vAlign,
            visible: !KicadHideFlag.isTextHidden(property)
        })
    }
    return properties
}

/**
 * Resolves symbol property horizontal justification.
 * @param {Array} property Property node.
 * @returns {string}
 */
function propertyTextHAlign(property) {
    const justify = child(child(property, 'effects'), 'justify') || []
    return firstJustify(justify, ['left', 'center', 'right']) || 'center'
}

/**
 * Parses text font information.
 * @param {Array} node Text node.
 * @returns {{ size: number, width: number, height: number, hAlign: string, vAlign: string }}
 */
function parseTextFont(node) {
    const effects = child(node, 'effects')
    const font = child(effects, 'font')
    const size = child(font, 'size') || ['size', 1.27, 1.27]
    const justify = child(effects, 'justify') || []
    // KiCad states the height of its letters before their width.
    const height = numberValue(size[1], 1.27)
    const width = numberValue(size[2], height)
    return {
        size: height,
        width,
        height,
        ...KicadTextFont.onSheet(font, width, height),
        hAlign: firstJustify(justify, ['left', 'center', 'right']) || 'left',
        vAlign: firstJustify(justify, ['top', 'center', 'bottom']) || 'center'
    }
}

/**
 * Finds a justify token.
 * @param {Array} justify Justify node.
 * @param {string[]} options Accepted values.
 * @returns {string}
 */
function firstJustify(justify, options) {
    return (
        justify.slice(1).find((token) => options.includes(String(token))) || ''
    )
}

/**
 * Parses an at node.
 * @param {Array | undefined} node At node.
 * @returns {{ x: number, y: number, rotation: number }}
 */
function parseAt(node) {
    return {
        x: numberValue(node?.[1], 0),
        y: numberValue(node?.[2], 0),
        rotation: numberValue(node?.[3], 0)
    }
}

/**
 * Parses point list.
 * @param {Array | undefined} node Points node.
 * @returns {{ x: number, y: number }[]}
 */
function parsePoints(node) {
    return children(node, 'xy').map((entry) => ({
        x: numberValue(entry[1], 0),
        y: numberValue(entry[2], 0)
    }))
}

/**
 * Finds direct child nodes.
 * @param {Array | undefined} node Parent node.
 * @param {string} [name] Optional child name.
 * @returns {Array[]}
 */
function children(node, name) {
    if (!Array.isArray(node)) return []
    return node.filter((entry) => {
        return Array.isArray(entry) && (!name || entry[0] === name)
    })
}

/**
 * Finds the first named direct child.
 * @param {Array | undefined} node Parent node.
 * @param {string} name Child name.
 * @returns {Array | undefined}
 */
function child(node, name) {
    return children(node, name)[0]
}

/**
 * Checks for a named child.
 * @param {Array | undefined} node Parent node.
 * @param {string} name Child name.
 * @returns {boolean}
 */
function hasChild(node, name) {
    return Boolean(child(node, name))
}

/**
 * Checks node type.
 * @param {unknown} node Node.
 * @param {string} name Expected name.
 * @returns {boolean}
 */
function isNode(node, name) {
    return Array.isArray(node) && node[0] === name
}

/**
 * Reads text value from a simple node.
 * @param {Array | undefined} node Node.
 * @returns {string}
 */
function textValue(node) {
    return String(node?.[1] || '')
}

/**
 * Reads a number with fallback.
 * @param {unknown} value Value.
 * @param {number} fallback Fallback.
 * @returns {number}
 */
function numberValue(value, fallback) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
}

/**
 * Strips a file extension.
 * @param {string} fileName File name.
 * @returns {string}
 */
function stripExtension(fileName) {
    return String(fileName || '').replace(/\.[^.]+$/, '')
}
