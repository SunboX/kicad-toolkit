// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { KicadHideFlag } from './KicadHideFlag.mjs'
import { KicadRectangle } from './KicadRectangle.mjs'
import { KicadSchematicStyleParser } from './KicadSchematicStyleParser.mjs'
import { KicadSymbolInheritance } from './KicadSymbolInheritance.mjs'
import { KicadSymbolSettings } from './KicadSymbolSettings.mjs'
import { KicadSymbolTextParser } from './KicadSymbolTextParser.mjs'
import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'
import { NormalizedModelSchema } from './NormalizedModelSchema.mjs'
import { SExpressionParser } from './SExpressionParser.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

/** Shares of the time that the text of a library and its symbols take. */
const TEXT_SHARE = 0.5
const SYMBOL_SHARE = 0.45

/**
 * Parses standalone KiCad schematic symbol library files.
 */
export class KicadSymbolLibraryParser {
    /**
     * Parses a .kicad_sym source document.
     * @param {string} source Symbol library source text.
     * @param {{ fileName?: string }} [options] Parser options.
     * @returns {object}
     */
    static parse(source, options = {}) {
        const parsed = WorkProgress.part(TEXT_SHARE, () =>
            SExpressionParser.parseWithMetadata(source)
        )

        if (SExpressionTree.nodeName(parsed.root) !== 'kicad_symbol_lib') {
            throw new Error('Expected kicad_symbol_lib root')
        }

        const fileName = String(options.fileName || '')
        const version = SExpressionTree.numberValue(
            SExpressionTree.child(parsed.root, 'version')?.[1],
            0
        )
        const resolved = KicadSymbolInheritance.resolve(
            SExpressionTree.children(parsed.root, 'symbol'),
            version
        )
        const symbolCount = resolved.symbols.length
        const symbols = WorkProgress.part(
            SYMBOL_SHARE,
            () =>
                resolved.symbols.map(({ node, baseName }, index) => {
                    const symbol = parseSymbol(node, baseName)
                    WorkProgress.count(index + 1, symbolCount)
                    return symbol
                }),
            'project'
        )
        const pinCount = sum(symbols, 'pinCount')
        const propertyCount = sum(symbols, 'propertyCount')
        const graphicCount = sum(symbols, 'graphicCount')

        return NormalizedModelSchema.attach({
            sourceFormat: 'kicad',
            kind: 'symbol-library',
            fileType: 'kicad_sym',
            fileName,
            summary: {
                title: stripExtension(fileName) || 'KiCad symbol library',
                symbolCount: symbols.length,
                pinCount,
                propertyCount,
                graphicCount
            },
            diagnostics: [
                {
                    severity: 'info',
                    message:
                        'Recovered ' +
                        symbols.length +
                        ' standalone KiCad symbol library entries.'
                },
                ...resolved.diagnostics
            ],
            version,
            generator: SExpressionTree.textValue(
                SExpressionTree.child(parsed.root, 'generator')
            ),
            generatorVersion: SExpressionTree.textValue(
                SExpressionTree.child(parsed.root, 'generator_version')
            ),
            symbols,
            schematicLibrary: {
                symbols
            },
            rawLibrary: parsed.root,
            sexpr: parsed.metadata,
            bom: []
        })
    }
}

/**
 * Parses one top-level library symbol.
 * @param {Array} node Symbol node with everything it takes from its base.
 * @param {string} baseName Name of the symbol it extends, or an empty text.
 * @returns {object}
 */
function parseSymbol(node, baseName) {
    const name = SExpressionTree.textValue(node)
    const itemName = KicadSymbolInheritance.itemName(name)
    const settings = KicadSymbolSettings.ofLibrarySymbol(node)
    const properties = SExpressionTree.propertyObject(node)
    const units = SExpressionTree.children(node, 'symbol').map(
        parseNestedSymbol
    )
    const parts = [parseDrawing(node, KicadSymbolUnits.first), ...units]
    const collect = (read) => parts.flatMap(read)
    const pins = collect((part) => part.pins)
    const graphics = Object.fromEntries(
        Object.keys(parts[0].graphics).map((family) => [
            family,
            collect((part) => part.graphics[family])
        ])
    )
    const graphicCount = Object.values(graphics).reduce(
        (total, entries) => total + entries.length,
        0
    )

    return {
        name,
        itemName,
        ...(baseName ? { baseName } : {}),
        properties,
        ...settings,
        pinCount: pins.length,
        propertyCount: settings.propertyRows.length,
        graphicCount,
        pins,
        graphics,
        texts: collect((part) => part.texts),
        textBoxes: collect((part) => part.textBoxes),
        units,
        rawSymbol: node
    }
}

/**
 * Parses one nested unit/body symbol node. All units show the content of a
 * nested symbol whose name states no unit.
 * @param {Array} node Nested symbol node.
 * @returns {object}
 */
function parseNestedSymbol(node) {
    const name = SExpressionTree.textValue(node)
    const place = KicadSymbolUnits.fromName(name) || { unit: 0, convert: 0 }
    return { name, ...place, ...parseDrawing(node, place), rawSymbol: node }
}

/**
 * Parses the pins, shapes, and texts of one symbol node. Every row states the
 * unit and the body style it belongs to.
 * @param {Array} node Library symbol node or nested symbol node.
 * @param {{ unit: number, convert: number }} place Unit and body style.
 * @returns {{ pins: object[], graphics: Record<string, object[]>, texts: object[], textBoxes: object[] }}
 */
function parseDrawing(node, place) {
    const read = (name, parse) =>
        SExpressionTree.children(node, name).map((entry) => ({
            ...parse(entry),
            ...place
        }))
    return {
        pins: read('pin', parsePin),
        graphics: {
            lines: read('polyline', parsePolyline),
            rectangles: read('rectangle', parseRectangle),
            circles: read('circle', parseCircle),
            arcs: read('arc', parseArc),
            beziers: read('bezier', parseBezier)
        },
        texts: read('text', parseText),
        textBoxes: read('text_box', parseTextBox)
    }
}

/**
 * Parses one library symbol pin.
 * @param {Array} node Pin node.
 * @returns {object}
 */
function parsePin(node) {
    const at = parseAt(SExpressionTree.child(node, 'at'))
    const nameNode = SExpressionTree.child(node, 'name')
    const numberNode = SExpressionTree.child(node, 'number')

    return {
        electricalType: String(node?.[1] || ''),
        shape: String(node?.[2] || ''),
        name: SExpressionTree.textValue(nameNode),
        number: SExpressionTree.textValue(numberNode),
        at,
        length: SExpressionTree.numberValue(
            SExpressionTree.child(node, 'length')?.[1],
            0
        ),
        orientation: orientationFromRotation(at.rotation),
        hidden: KicadHideFlag.isSet(node)
    }
}

/**
 * Parses a symbol polyline primitive.
 * @param {Array} node Polyline node.
 * @returns {object}
 */
function parsePolyline(node) {
    return {
        type: 'polyline',
        points: parsePoints(SExpressionTree.child(node, 'pts')),
        stroke: parseStroke(node),
        fill: parseFill(node),
        raw: node
    }
}

/**
 * Parses a symbol rectangle primitive.
 * @param {Array} node Rectangle node.
 * @returns {object}
 */
function parseRectangle(node) {
    const radius = KicadRectangle.radius(node)
    return {
        type: 'rectangle',
        start: SExpressionTree.vec2(SExpressionTree.child(node, 'start')),
        end: SExpressionTree.vec2(SExpressionTree.child(node, 'end')),
        ...(radius ? { radius } : {}),
        stroke: parseStroke(node),
        fill: parseFill(node),
        raw: node
    }
}

/**
 * Parses a symbol circle primitive.
 * @param {Array} node Circle node.
 * @returns {object}
 */
function parseCircle(node) {
    return {
        type: 'circle',
        center: SExpressionTree.vec2(SExpressionTree.child(node, 'center')),
        radius: SExpressionTree.numberValue(
            SExpressionTree.child(node, 'radius')?.[1],
            0
        ),
        stroke: parseStroke(node),
        fill: parseFill(node),
        raw: node
    }
}

/**
 * Parses a symbol arc primitive.
 * @param {Array} node Arc node.
 * @returns {object}
 */
function parseArc(node) {
    return {
        type: 'arc',
        start: SExpressionTree.vec2(SExpressionTree.child(node, 'start')),
        mid: SExpressionTree.vec2(SExpressionTree.child(node, 'mid')),
        end: SExpressionTree.vec2(SExpressionTree.child(node, 'end')),
        stroke: parseStroke(node),
        fill: parseFill(node),
        raw: node
    }
}

/**
 * Parses a symbol Bezier primitive.
 * @param {Array} node Bezier node.
 * @returns {object}
 */
function parseBezier(node) {
    return {
        type: 'bezier',
        points: parsePoints(SExpressionTree.child(node, 'pts')),
        stroke: parseStroke(node),
        fill: parseFill(node),
        raw: node
    }
}

/**
 * Parses a text that belongs to the drawing of a symbol.
 * @param {Array} node Text node.
 * @returns {object}
 */
function parseText(node) {
    return { ...KicadSymbolTextParser.text(node), raw: node }
}

/**
 * Parses a text box of a symbol.
 * @param {Array} node Text box node.
 * @returns {object}
 */
function parseTextBox(node) {
    return {
        ...KicadSymbolTextParser.textBox(node),
        stroke: parseStroke(node),
        fill: parseFill(node),
        raw: node
    }
}

/**
 * Parses a KiCad at node.
 * @param {Array | undefined} node At node.
 * @returns {{ x: number, y: number, rotation: number }}
 */
function parseAt(node) {
    return {
        x: SExpressionTree.numberValue(node?.[1], 0),
        y: SExpressionTree.numberValue(node?.[2], 0),
        rotation: SExpressionTree.numberValue(node?.[3], 0)
    }
}

/**
 * Parses a KiCad point list.
 * @param {Array | undefined} node Points node.
 * @returns {{ x: number, y: number }[]}
 */
function parsePoints(node) {
    return SExpressionTree.children(node, 'xy').map((entry) =>
        SExpressionTree.vec2(entry)
    )
}

/**
 * Parses the stroke of a symbol primitive. A color is given only where the
 * file chose one.
 * @param {Array} node Primitive node.
 * @returns {{ width: number, type: string, color?: string }}
 */
function parseStroke(node) {
    const stroke = SExpressionTree.child(node, 'stroke')
    const color = KicadSchematicStyleParser.strokeColor(node)
    return {
        width: SExpressionTree.numberValue(
            SExpressionTree.child(stroke, 'width')?.[1],
            0
        ),
        type: SExpressionTree.textValue(SExpressionTree.child(stroke, 'type')),
        ...(color ? { color } : {})
    }
}

/**
 * Parses the fill of a symbol primitive. A color is given only where the file
 * chose one.
 * @param {Array} node Primitive node.
 * @returns {{ type: string, color?: string }}
 */
function parseFill(node) {
    const color = KicadSchematicStyleParser.fillColor(node)
    return {
        type: SExpressionTree.textValue(
            SExpressionTree.child(SExpressionTree.child(node, 'fill'), 'type')
        ),
        ...(color ? { color } : {})
    }
}

/**
 * Resolves the KiCad pin direction token from its rotation.
 * @param {number} rotation Pin rotation in degrees.
 * @returns {'right' | 'top' | 'left' | 'bottom'}
 */
function orientationFromRotation(rotation) {
    const normalized = ((Math.round(Number(rotation) || 0) % 360) + 360) % 360
    if (normalized === 90) return 'top'
    if (normalized === 180) return 'left'
    if (normalized === 270) return 'bottom'
    return 'right'
}

/**
 * Sums numeric fields across records.
 * @param {object[]} records Records to inspect.
 * @param {string} field Numeric field name.
 * @returns {number}
 */
function sum(records, field) {
    return records.reduce(
        (total, record) => total + Number(record[field] || 0),
        0
    )
}

/**
 * Removes the last extension from a file name.
 * @param {string} fileName Source file name.
 * @returns {string}
 */
function stripExtension(fileName) {
    return String(fileName || '')
        .replace(/\\/g, '/')
        .split('/')
        .at(-1)
        .replace(/\.[^.]+$/, '')
}
