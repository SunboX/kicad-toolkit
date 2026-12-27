// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from '../core/kicad/SExpressionTree.mjs'
import { KicadSvgUtils } from './KicadSvgUtils.mjs'
import { SchematicSvgUtils } from './SchematicSvgUtils.mjs'
import { SchematicSvgImageRenderer } from './SchematicSvgImageRenderer.mjs'
import { worksheetTextSize } from './SchematicSvgTextMetrics.mjs'

const { child, children, numberValue, textValue } = SExpressionTree
const { formatNumber: fmt } = KicadSvgUtils

/**
 * Draws the project worksheet in paper millimetres. A worksheet owns the
 * entire border and title area. Even a blank one replaces the built-in layout.
 */
export class SchematicSvgWorksheetRenderer {
    /**
     * Renders a resolved KiCad drawing sheet.
     * @param {object} sheet Page metadata including the parsed worksheet.
     * @param {object} options Stroke renderer, colours, scale, file name and project variables.
     * @returns {string} Worksheet SVG.
     */
    static render(sheet, options) {
        if (sheet.borderOn === false && sheet.titleBlockOn === false) return ''
        const worksheet = sheet.worksheet
        const setup = worksheet.setup
        const frame = pageFrame(sheet)
        const variables = sheetVariables(sheet, options)
        const firstPage = String(variables['#']) === '1'
        const markup = []
        // A small worksheet may request billions of repeated graphics. Bound
        // extra work and repeated SVG while always drawing the original items.
        let copiesLeft = 10000
        let copyBytesLeft = 8 * 1024 * 1024
        const items = [
            ...worksheet.rectangles,
            ...worksheet.lines,
            ...worksheet.polygons,
            ...worksheet.bitmaps,
            ...worksheet.texts
        ]
        for (const item of items) {
            const pageOption = textValue(child(item.raw, 'option'))
            if (pageOption === 'page1only' && !firstPage) continue
            if (pageOption === 'notonpage1' && firstPage) continue
            const start = child(item.raw, item.start ? 'start' : 'pos')
            const end = child(item.raw, 'end')
            const dx = numberValue(child(item.raw, 'incrx'), 0)
            const dy = numberValue(child(item.raw, 'incry'), 0)
            const count = Math.max(
                1,
                Math.min(
                    1 + copiesLeft,
                    Math.trunc(numberValue(child(item.raw, 'repeat'), 1))
                )
            )
            for (let index = 0; index < count; index += 1) {
                if (index && copyBytesLeft <= 0) break
                const a = position(start, frame, index * dx, index * dy)
                const b = end && position(end, frame, index * dx, index * dy)
                if (index && (!inside(frame, a) || (b && !inside(frame, b)))) {
                    continue
                }
                if (b && a.x === b.x && a.y === b.y) continue
                const svg = renderItem(
                    item,
                    a,
                    b,
                    index,
                    variables,
                    setup,
                    options
                )
                if (index > 0) {
                    copiesLeft -= 1
                    copyBytesLeft -= svg.length
                }
                markup.push(svg)
            }
        }
        const content = markup.join('')
        return content
            ? `<g class="schematic-worksheet" transform="scale(${fmt(options.displayScale)})" fill="none" stroke="${options.frameColor}">${content}</g>`
            : ''
    }
}

/**
 * Resolves the rectangle to whose corners items refer. Only a missing margin
 * falls back to 10 mm. An explicit zero runs to the edge of the paper.
 * @param {object} sheet Page and worksheet.
 * @returns {object} Bounds in millimetres.
 */
function pageFrame(sheet) {
    const setup = child(sheet.worksheet.rawWorksheet, 'setup')
    return {
        left: numberValue(child(setup, 'left_margin'), 10),
        top: numberValue(child(setup, 'top_margin'), 10),
        right: sheet.width - numberValue(child(setup, 'right_margin'), 10),
        bottom: sheet.height - numberValue(child(setup, 'bottom_margin'), 10)
    }
}

/**
 * Maps one local coordinate onto the page. Right and bottom count inwards.
 * @param {Array} node Position or endpoint.
 * @param {object} frame Margin rectangle.
 * @param {number} dx Repeated offset.
 * @param {number} dy Repeated offset.
 * @returns {{x:number,y:number}} Point on the page.
 */
function position(node, frame, dx, dy) {
    const corner = node?.[3] || 'rbcorner'
    const { x, y } = SExpressionTree.vec2(node)
    return {
        x:
            corner === 'ltcorner' || corner === 'lbcorner'
                ? frame.left + x + dx
                : frame.right - x - dx,
        y:
            corner === 'ltcorner' || corner === 'rtcorner'
                ? frame.top + y + dy
                : frame.bottom - y - dy
    }
}

/**
 * KiCad keeps the original item outside the margins, but suppresses copies there.
 * @param {object} frame Margin rectangle.
 * @param {object} point Projected position.
 * @returns {boolean}
 */
function inside(frame, point) {
    return (
        point.x >= frame.left &&
        point.x <= frame.right &&
        point.y >= frame.top &&
        point.y <= frame.bottom
    )
}

/**
 * Renders one instance at the projected position in millimetres.
 * @param {object} item Worksheet item.
 * @param {object} a Start or anchor.
 * @param {object | undefined} b Optional endpoint.
 * @param {number} index Repetition index.
 * @param {object} variables Page variables.
 * @param {object} setup Worksheet defaults.
 * @param {object} options Rendering context.
 * @returns {string}
 */
function renderItem(item, a, b, index, variables, setup, options) {
    const width =
        item.lineWidth ||
        numberValue(child(item.raw, 'linewidth'), 0) ||
        setup.lineWidth ||
        0.15
    if (item.type === 'line' && b) {
        return `<line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}" stroke-width="${fmt(width)}"/>`
    }
    if (item.type === 'rect' && b) {
        return `<rect x="${fmt(Math.min(a.x, b.x))}" y="${fmt(Math.min(a.y, b.y))}" width="${fmt(Math.abs(a.x - b.x))}" height="${fmt(Math.abs(a.y - b.y))}" stroke-width="${fmt(width)}"/>`
    }
    if (item.type === 'tbtext') {
        return renderText(item, a, index, variables, setup, options)
    }
    if (item.type === 'bitmap') return renderBitmap(item.raw, a)
    if (item.type === 'polygon' || item.type === 'poly') {
        return renderPolygon(item.raw, a, width, options.frameColor)
    }
    return ''
}

/**
 * Builds the label values for this page without mutating a shared template.
 * @param {object} sheet Page with resolved title block.
 * @param {object} options Rendering context.
 * @returns {object} Page variables.
 */
function sheetVariables(sheet, options) {
    const title = sheet.titleBlock || {}
    const path = title.sheetPath || title.sheetName || '/'
    const file = SchematicSvgUtils.basename(options.fileName)
    const variables = {
        ...options.projectParameters,
        '#': title.sheetNumber || '1',
        '##': title.sheetTotal || '1',
        TITLE: title.title || '',
        COMPANY: title.documentNumber || '',
        REVISION: title.revision || '',
        ISSUE_DATE: title.date || '',
        FILENAME: file,
        SHEETFILE: file,
        SHEETNAME: title.sheetName === '/' ? '' : title.sheetName || '',
        SHEETPATH: path.startsWith('/') ? path : `/${path}/`,
        PAPER: sheet.paperSize || '',
        PROJECTNAME: sheet.projectName || '',
        KICAD_VERSION:
            options.projectParameters?.KICAD_VERSION || 'KiCad E.D.A.'
    }
    for (let number = 1; number <= 9; number += 1) {
        variables['COMMENT' + number] = title.comments?.[number] || ''
    }
    return variables
}

const legacyVariables = {
    D: 'ISSUE_DATE',
    F: 'FILENAME',
    K: 'KICAD_VERSION',
    N: '##',
    P: 'SHEETPATH',
    R: 'REVISION',
    S: '#',
    T: 'TITLE',
    Y: 'COMPANY',
    Z: 'PAPER'
}

/**
 * Resolves both modern variables and the percent codes of older layouts.
 * @param {string} text Original text.
 * @param {object} variables Project and page values.
 * @returns {string}
 */
function expandText(text, variables) {
    return text.replace(
        /\$\{([^}]+)\}|%(C[0-8]|[DFKNPRSTYZ%])/gu,
        (match, name, legacy) => {
            if (legacy === '%') return '%'
            const key =
                name ||
                (legacy.startsWith('C')
                    ? 'COMMENT' + (Number(legacy[1]) + 1)
                    : legacyVariables[legacy])
            return Object.hasOwn(variables, key)
                ? String(variables[key] ?? '')
                : match
        }
    )
}

/**
 * KiCad increments the final digit or letter of a repeated label.
 * @param {string} value First label.
 * @param {number} delta Offset for this copy.
 * @returns {string}
 */
function incrementLabel(value, delta) {
    if (!value || !delta) return value
    const last = value.at(-1)
    const next = /[0-9]/u.test(last)
        ? Number(last) + delta
        : String.fromCharCode(last.charCodeAt(0) + delta)
    return value.slice(0, -1) + next
}

/**
 * Draws a text entry with the same stroke renderer as schematic labels.
 * @param {object} item Text item.
 * @param {object} point Text origin.
 * @param {number} index Repetition index.
 * @param {object} variables Page variables.
 * @param {object} setup Worksheet defaults.
 * @param {object} options Rendering context.
 * @returns {string}
 */
function renderText(item, point, index, variables, setup, options) {
    const raw = item.raw
    const increment = numberValue(child(raw, 'incrlabel'), 1)
    const expanded = expandText(item.text, variables).replaceAll('\\n', '\n')
    const value = expanded.includes('\n')
        ? expanded
        : incrementLabel(expanded, index * increment)
    if (!value.trim()) return ''
    const font = child(raw, 'font') || []
    const justify = child(raw, 'justify') || []
    const bold = font.includes('bold')
    const { sizeX, sizeY } = worksheetTextSize(expanded, {
        sizeX: item.fontSize.width || setup.textSize.width || 1.5,
        sizeY: item.fontSize.height || setup.textSize.height || 1.5,
        bold,
        maxLength: numberValue(child(raw, 'maxlen'), 0),
        maxHeight: numberValue(child(raw, 'maxheight'), 0)
    })
    const width =
        numberValue(child(font, 'linewidth'), 0) || setup.textLineWidth || 0.15
    return options.renderStrokeText({
        className: 'sheet-title-label',
        x: point.x,
        y: point.y,
        value,
        color: options.labelColor,
        sizeX,
        sizeY,
        thickness: bold ? Math.min(sizeX, sizeY) / 5 : width,
        italic: font.includes('italic'),
        hAlign: justify.includes('right')
            ? 'right'
            : justify.includes('center')
              ? 'center'
              : 'left',
        vAlign: justify.includes('top')
            ? 'top'
            : justify.includes('bottom')
              ? 'bottom'
              : 'center',
        rotation: -numberValue(child(raw, 'rotate'), 0)
    })
}

/**
 * Polygons are local to the anchor, with any rotation around that anchor.
 * @param {Array} raw Polygon node.
 * @param {object} point Origin.
 * @param {number} width Pen width.
 * @param {string} ink Frame colour.
 * @returns {string}
 */
function renderPolygon(raw, point, width, ink) {
    const angle = -numberValue(child(raw, 'rotate'), 0)
    const paths = children(raw, 'pts').map((list) => {
        const points = children(list, 'xy').map((xy) =>
            SExpressionTree.vec2(xy)
        )
        return KicadSvgUtils.pathFromPoints(points, { close: true })
    })
    if (!paths.length) return ''
    return `<path d="${paths.join(' ')}" transform="translate(${fmt(point.x)} ${fmt(point.y)}) rotate(${fmt(angle)})" fill="${ink}" fill-rule="evenodd" stroke-width="${fmt(width)}"/>`
}

/**
 * Converts old hexadecimal byte rows to the same base64 used by recent KiCad.
 * @param {Array} raw Bitmap node.
 * @returns {string}
 */
function bitmapData(raw) {
    const data = child(raw, 'data')
    if (data) return data.slice(1).join('')
    const rows = children(child(raw, 'pngdata'), 'data')
    const bytes = []
    for (const row of rows) {
        for (const hex of row.slice(1).join(' ').trim().split(/\s+/u)) {
            if (!/^[\da-f]{1,2}$/iu.test(hex)) return ''
            bytes.push(String.fromCharCode(Number.parseInt(hex, 16)))
        }
    }
    return globalThis.btoa(bytes.join(''))
}

/**
 * KiCad positions bitmaps by their centre, in units of 1/300 inch per pixel.
 * @param {Array} raw Bitmap node.
 * @param {object} point Image centre.
 * @returns {string}
 */
function renderBitmap(raw, point) {
    return SchematicSvgImageRenderer.renderImages([
        {
            x: point.x,
            y: point.y,
            centered: true,
            scale: ((numberValue(child(raw, 'scale'), 1) || 1) * 25.4) / 300,
            data: bitmapData(raw)
        }
    ])
}
