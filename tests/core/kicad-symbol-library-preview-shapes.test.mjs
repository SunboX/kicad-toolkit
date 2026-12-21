// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonKicadProjectExporter } from '../../src/core/kicad/CircuitJsonKicadProjectExporter.mjs'
import { KicadParser } from '../../src/core/kicad/KicadParser.mjs'
import { KicadSymbolLibraryParser } from '../../src/core/kicad/KicadSymbolLibraryParser.mjs'

const INK = '#1f2430'
const RED = 'rgba(200,40,40,1)'
const GREEN = 'rgba(40,160,60,1)'
const BODY = 'color of the symbol body'
const LINE = '(stroke (width 0.2) (type default))'
// One shape of every kind. All of them lie above the origin of their symbol.
const SHAPES = {
    rectangle: '(start -2 1) (end 2 5)',
    circle: '(center 0 3) (radius 2)',
    arc: '(start -2 1) (mid 0 3) (end 2 1)',
    polyline: '(pts (xy -2 1) (xy 0 5) (xy 2 1))',
    bezier: '(pts (xy -2 1) (xy -2 5) (xy 2 5) (xy 2 1))'
}
const KINDS = Object.keys(SHAPES)

/**
 * Builds one fake library shape.
 * @param {string} kind Shape kind.
 * @param {string} style Stroke and fill of the shape.
 * @returns {string}
 */
function shape(kind, style) {
    return `(${kind} ${SHAPES[kind]} ${style})`
}

/**
 * Builds one fake library pin.
 * @param {number} number Pin number.
 * @param {string} at Connection point and rotation.
 * @returns {string}
 */
function pin(number, at) {
    const effects = '(effects (font (size 1.27 1.27)))'
    return `(pin passive line (at ${at}) (length 2)
        (name "${number}" ${effects}) (number "${number}" ${effects}))`
}

/**
 * Converts one fake symbol made of shapes to CircuitJSON rows.
 * @param {string[]} shapes Shape sources.
 * @param {string} [pins] Pin sources.
 * @returns {object[]}
 */
function preview(shapes, pins = '') {
    return KicadParser.parseArrayBuffer(
        'Fake.kicad_sym',
        new TextEncoder().encode(
            `(kicad_symbol_lib (version 20251024) (generator "fake")
                (symbol "PART"
                    (symbol "PART_0_1" ${shapes.join('\n')})
                    (symbol "PART_1_1" ${pins})))`
        )
    )
}

/**
 * Returns the filled areas in the order of the rows.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function areaColors(rows) {
    return rows
        .filter((row) => row.is_filled)
        .map((row) => row.fill_color ?? BODY)
}

/**
 * Returns the different lines of the shapes.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]}
 */
function lineStyles(rows) {
    const lines = rows
        .filter((row) => row.stroke_width > 0)
        .map((row) => (row.stroke_color ?? row.color) + ' ' + row.stroke_width)
    return [...new Set(lines)]
}

/**
 * Sends preview rows back to KiCad and returns the shapes of the symbol.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {{ text: string, graphics: Record<string, object[]> }}
 */
function wayBack(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'Way Back'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_sym'))
    const text = new TextDecoder().decode(bytes)
    return {
        text,
        graphics: KicadSymbolLibraryParser.parse(text).symbols[0].graphics
    }
}

test('library preview fills the shapes KiCad fills', () => {
    const fills = [
        ['', []],
        ['(fill)', []],
        ['(fill (type none))', []],
        ['(fill (type background))', [BODY]],
        ['(fill (type outline))', [INK]],
        ['(fill (type color) (color 40 160 60 1))', [GREEN]],
        // KiCad reads a color of its own only together with its type.
        ['(fill (type background) (color 40 160 60 1))', [BODY]],
        ['(fill (type outline) (color 40 160 60 1))', [INK]],
        ['(fill (color 40 160 60 1))', []],
        // No chosen color means the color of the layer.
        ['(fill (type color))', [INK]],
        ['(fill (type color) (color 0 0 0 0))', [INK]],
        // KiCad 10 hatches shapes on sheets, but not in symbols.
        ['(fill (type hatch) (color 40 160 60 1))', []],
        ['(fill (type reverse_hatch) (color 40 160 60 1))', []],
        ['(fill (type cross_hatch) (color 40 160 60 1))', []]
    ]
    for (const kind of KINDS) {
        for (const [fill, expected] of fills) {
            const rows = preview([shape(kind, `${LINE} ${fill}`)])
            assert.deepEqual(areaColors(rows), expected, `${kind} ${fill}`)
            assert.deepEqual(lineStyles(rows), [INK + ' 0.2'], kind)
        }
    }
})

test('library preview keeps the line color of a shape', () => {
    const stroke = (color) =>
        `(stroke (width 0.2) (type default) (color ${color}))`

    for (const kind of KINDS) {
        const red = (fill) =>
            preview([shape(kind, `${stroke('200 40 40 1')} ${fill}`)])

        assert.deepEqual(lineStyles(red('')), [RED + ' 0.2'], kind)
        assert.deepEqual(areaColors(red('(fill (type outline))')), [RED], kind)
        assert.deepEqual(areaColors(red('(fill (type color))')), [INK], kind)
        // Four zeros stand for a color nobody chose.
        assert.deepEqual(
            lineStyles(preview([shape(kind, stroke('0 0 0 0'))])),
            [INK + ' 0.2'],
            kind
        )
    }
})

test('library preview draws a line only where KiCad draws one', () => {
    const lines = (kind, stroke) =>
        lineStyles(preview([shape(kind, `${stroke} (fill (type background))`)]))

    for (const kind of KINDS) {
        assert.deepEqual(lines(kind, ''), [INK + ' 0.15'], kind)
        assert.deepEqual(lines(kind, '(stroke (width 0))'), [INK + ' 0.15'])
        // KiCad stores a negative width for a shape without a line.
        assert.deepEqual(lines(kind, '(stroke (width -0.0001))'), [], kind)
    }
    const bare = '(stroke (width -0.0001)) (fill (type background))'
    for (const kind of KINDS) {
        assert.deepEqual(areaColors(preview([shape(kind, bare)])), [BODY])
    }
})

test('the line around a filled library shape stays open', () => {
    const filled = (kind) =>
        preview([shape(kind, `${LINE} (fill (type background))`)])

    const segments = filled('polyline').filter(
        (row) => row.type === 'schematic_line'
    )
    assert.deepEqual(
        segments.map(({ x1, y1, x2, y2 }) => [x1, y1, x2, y2]),
        [
            [-2, -1, 0, -5],
            [0, -5, 2, -1]
        ]
    )
    for (const kind of ['arc', 'bezier']) {
        const [area, line] = filled(kind).filter(
            (row) => row.type === 'schematic_path'
        )
        assert.deepEqual([area.is_filled, area.stroke_width], [true, 0])
        assert.deepEqual([line.is_filled, line.stroke_width], [false, 0.2])
        assert.deepEqual(line.points[0], { x: -2, y: -1 })
        assert.deepEqual(line.points.at(-1), { x: 2, y: -1 })
    }
})

test('a filled library arc covers a slice up to its center', () => {
    const slice = (points) =>
        preview([`(arc ${points} ${LINE} (fill (type background)))`]).find(
            (row) => row.is_filled
        ).points

    for (const [points, center, radius, middle] of [
        // A quarter, a half, and three quarters of a circle, in both senses.
        ['(start 0 2) (mid 1.4142 1.4142) (end 2 0)', [0, 0], 2, [1, -1]],
        ['(start -2 1) (mid 0 3) (end 2 1)', [0, -1], 2, [0, -1]],
        ['(start 2 1) (mid 0 3) (end -2 1)', [0, -1], 2, [0, -1]],
        ['(start 0 2) (mid -1.4142 -1.4142) (end 2 0)', [0, 0], 2, [-1, 1]]
    ]) {
        const outline = slice(points)
        const tip = outline.at(-1)
        assert.equal(
            Math.hypot(tip.x - center[0], tip.y - center[1]) < 1e-3,
            true
        )
        for (const point of outline.slice(0, -1)) {
            const away = Math.hypot(point.x - center[0], point.y - center[1])
            assert.equal(Math.abs(away - radius) < 1e-3, true)
        }
        // The slice lies on the side of the middle point of the arc.
        assert.equal(
            outline.some(
                (point) =>
                    Math.abs(
                        Math.atan2(point.y - center[1], point.x - center[0]) -
                            Math.atan2(middle[1], middle[0])
                    ) < 0.05
            ),
            true
        )
    }
})

test('a library arc without a circle stays a line', () => {
    const rows = preview([
        `(arc (start -2 1) (mid 0 1) (end 2 1) ${LINE} (fill (type background)))`
    ])

    assert.deepEqual(areaColors(rows), [])
    assert.deepEqual(lineStyles(rows), [INK + ' 0.2'])
})

test('areas in line color lie above other areas of a library symbol', () => {
    const rows = preview([
        shape('polyline', `${LINE} (fill (type outline))`),
        shape('arc', `${LINE} (fill (type color) (color 40 160 60 1))`),
        shape('bezier', `${LINE} (fill (type background))`)
    ])
    const areas = rows.filter((row) => row.is_filled)

    assert.deepEqual(areaColors(rows), [GREEN, BODY, INK])
    // No area covers a line.
    assert.equal(
        rows.lastIndexOf(areas.at(-1)) <
            rows.findIndex((row) => row.stroke_width > 0),
        true
    )
})

test('a library symbol ends where its arc ends', () => {
    // Three quarters of a circle reach further than start, middle, and end.
    const arc = '(start 0 2) (mid -1.4142 -1.4142) (end 2 0)'
    const ports = preview(
        [`(arc ${arc} ${LINE} (fill (type none)))`],
        pin(1, '-4 0 0') + pin(2, '0 -4 90')
    ).filter((row) => row.type === 'schematic_port')

    assert.deepEqual(
        ports.map((port) => [
            port.side_of_component,
            Math.round(port.distance_from_component_edge * 1000) / 1000
        ]),
        [
            ['left', 2],
            ['bottom', 2]
        ]
    )
})

test('library shapes come back to KiCad where they were', () => {
    // The pins make the symbol as high below its origin as above.
    const { graphics } = wayBack(
        preview(
            KINDS.map((kind) => shape(kind, LINE)),
            pin(1, '0 6 270') + pin(2, '0 -6 90')
        )
    )
    const [rectangle] = graphics.rectangles
    const [circle] = graphics.circles
    const [arc] = graphics.arcs
    const drawn = graphics.lines.flatMap(({ points }) =>
        points.map(({ x, y }) => x + ' ' + y)
    )

    assert.deepEqual(
        [rectangle.start, rectangle.end],
        [
            { x: -2, y: 1 },
            { x: 2, y: 5 }
        ]
    )
    assert.deepEqual([circle.center, circle.radius], [{ x: 0, y: 3 }, 2])
    assert.deepEqual(
        [arc.start, arc.mid, arc.end],
        [
            { x: -2, y: 1 },
            { x: 0, y: 3 },
            { x: 2, y: 1 }
        ]
    )
    // The top of the polyline and the top of the curve.
    assert.equal(drawn.includes('0 5'), true)
    assert.equal(drawn.includes('0 4'), true)
})

test('library shapes without a line come back to KiCad without one', () => {
    const bare = '(stroke (width -0.0001)) (fill (type background))'
    const { text, graphics } = wayBack(
        preview(KINDS.map((kind) => shape(kind, bare)))
    )
    const shapes = Object.values(graphics).flat()

    assert.equal(shapes.length, KINDS.length)
    for (const { stroke, fill } of shapes) {
        assert.equal(stroke.width < 0, true)
        assert.equal(fill.type, 'background')
    }
    assert.match(text, /\(width -0\.0001\)/)
})
