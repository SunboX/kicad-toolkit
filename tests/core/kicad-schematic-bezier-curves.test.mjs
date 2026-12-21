// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonModelAdapter } from '../../src/core/circuit-json/CircuitJsonModelAdapter.mjs'
import { KicadSchematicParser } from '../../src/core/kicad/KicadSchematicParser.mjs'
import { Parser } from '../../src/parser.mjs'
import { SchematicSvgRenderer } from '../../src/ui/SchematicSvgRenderer.mjs'

const INK = '#1f2430'
const SYMBOL_INK = 'var(--schematic-power-color)'
const BODY_COLOR = 'var(--schematic-fill-color)'
const GREEN = 'rgba(40,160,60,0.5)'
const STROKE = '(stroke (width 0.2) (type default))'

// Every way in which KiCad fills an area or leaves it empty.
const FILLS = [
    { source: '', filled: false },
    { source: '(fill)', filled: false },
    { source: '(fill (type none))', filled: false },
    {
        source: '(fill (type outline))',
        filled: true,
        color: INK,
        painted: SYMBOL_INK
    },
    {
        source: '(fill (type background))',
        filled: true,
        color: undefined,
        painted: BODY_COLOR
    },
    {
        source: '(fill (type color) (color 40 160 60 0.5))',
        filled: true,
        color: GREEN,
        painted: GREEN
    }
]
// KiCad 10 hatches closed shapes only.
const HATCHES = ['hatch', 'reverse_hatch', 'cross_hatch'].map(
    (type) => `(fill (type ${type}) (color 40 160 60 1))`
)

// The same curve in every orientation. Its start, its middle, and its end are
// where KiCad 10 draws them in its own export, relative to the symbol.
const CURVE = '(xy -4 0) (xy -2 6) (xy 3 5) (xy 4 -2)'
const ORIENTATIONS = [
    [0, '', [-4, 0], [0.375, -3.875], [4, 2]],
    [90, '', [0, 4], [-3.875, -0.375], [2, -4]],
    [180, '', [4, 0], [-0.375, 3.875], [-4, -2]],
    [270, '', [0, -4], [3.875, 0.375], [-2, 4]],
    [0, 'x', [-4, 0], [0.375, 3.875], [4, -2]],
    [90, 'x', [0, -4], [-3.875, 0.375], [2, 4]],
    [180, 'x', [4, 0], [-0.375, -3.875], [-4, 2]],
    [270, 'x', [0, 4], [3.875, -0.375], [-2, -4]],
    [0, 'y', [4, 0], [-0.375, -3.875], [-4, 2]],
    [90, 'y', [0, 4], [3.875, -0.375], [-2, -4]],
    [180, 'y', [-4, 0], [0.375, 3.875], [4, -2]],
    [270, 'y', [0, -4], [-3.875, 0.375], [2, 4]]
]

/**
 * Builds a fake curve.
 * @param {string} [fill] Fill node.
 * @param {string} [stroke] Stroke node.
 * @returns {string}
 */
function curve(fill = '', stroke = STROKE) {
    return `(bezier (pts ${CURVE}) ${stroke} ${fill})`
}

/**
 * Builds one fake shape of every other kind. The polyline ends where it starts.
 * @param {string} fill Fill node.
 * @returns {string}
 */
function otherShapes(fill) {
    return `
        (polyline (pts (xy 1 1) (xy 5 1) (xy 5 5) (xy 1 1)) ${STROKE} ${fill})
        (rectangle (start 1 1) (end 5 5) ${STROKE} ${fill})
        (circle (center 3 3) (radius 2) ${STROKE} ${fill})
        (arc (start 1 3) (mid 3 1) (end 5 3) ${STROKE} ${fill})`
}

/**
 * Builds a fake sheet that places one symbol.
 * @param {string} graphics Graphics of the symbol.
 * @param {{ rotation?: number, mirror?: string }} [placement] Orientation of the symbol.
 * @returns {string}
 */
function symbolSheet(graphics, placement = {}) {
    return `(kicad_sch (version 20260306) (paper "A4")
        (lib_symbols
            (symbol "Fake:PART" (symbol "PART_0_1" ${graphics})))
        (symbol (lib_id "Fake:PART") (at 50 40 ${placement.rotation ?? 0})
            ${placement.mirror ? `(mirror ${placement.mirror})` : ''}
            (unit 1) (uuid "fake-part")
            (property "Reference" "U1" (at 50 30 0))
            (property "Value" "PART" (at 50 50 0))))`
}

/**
 * Builds a fake sheet with graphics of its own.
 * @param {string} graphics Graphics of the sheet.
 * @returns {string}
 */
function plainSheet(graphics) {
    return `(kicad_sch (version 20260306) (paper "A4") (lib_symbols)
        ${graphics})`
}

/**
 * Opens a fake sheet as CircuitJSON.
 * @param {string} source Sheet source.
 * @returns {object[]}
 */
function canonical(source) {
    return Parser.parse({ fileName: 'fake.kicad_sch', data: source }).model
}

/**
 * Returns the paths of the curves of a CircuitJSON model.
 * @param {object[]} model CircuitJSON rows.
 * @returns {object[]}
 */
function curveRows(model) {
    return model.filter(
        (row) =>
            row.type === 'schematic_path' &&
            row.schematic_path_id.includes('schematic_bezier')
    )
}

/**
 * Draws a fake sheet and returns the marks of its curves in paint order.
 * @param {string} source Sheet source.
 * @returns {{ pass: string, d: string, fill: string, stroke: string }[]}
 */
function drawnCurves(source) {
    const markup = SchematicSvgRenderer.render(
        KicadSchematicParser.parse(source, { fileName: 'fake.kicad_sch' })
    )
    return [
        ...markup.matchAll(
            /class="schematic-bezier schematic-shape-(\w+)" d="([^"]*)" fill="([^"]*)" stroke="([^"]*)"/g
        )
    ].map(([, pass, d, fill, stroke]) => ({ pass, d, fill, stroke }))
}

test('a sheet opens with a curve of every fill', () => {
    for (const { source, filled, color } of FILLS) {
        for (const sheet of [
            symbolSheet(curve(source)),
            plainSheet(curve(source))
        ]) {
            const [row, ...others] = curveRows(canonical(sheet))

            assert.equal(others.length, 0)
            assert.equal(row.is_filled, filled, source)
            assert.equal(row.fill_color, color, source)
        }
    }
})

test('curves read their fill like the other shapes', () => {
    const chosen = [...FILLS.map((fill) => fill.source), ...HATCHES]
    for (const fill of chosen) {
        for (const sheet of [symbolSheet, plainSheet]) {
            const { schematic } = KicadSchematicParser.parse(
                sheet(curve(fill) + otherShapes(fill))
            )
            const style = ({ fill, fillColor }) => ({ fill, fillColor })
            const expected = style(schematic.beziers[0])

            for (const shape of [
                ...schematic.polygons,
                ...schematic.rectangles,
                ...schematic.ellipses,
                ...schematic.arcs
            ]) {
                assert.deepEqual(style(shape), expected, fill)
            }
        }
    }
})

test('CircuitJSON keeps the fill of every other shape', () => {
    for (const { source, filled, color } of FILLS) {
        const ruleArea = `(rule_area (polyline
            (pts (xy 1 1) (xy 5 1) (xy 5 5) (xy 1 1)) ${STROKE} ${source}))`
        for (const model of [
            canonical(symbolSheet(otherShapes(source))),
            canonical(plainSheet(otherShapes(source) + ruleArea))
        ]) {
            const areas = model.filter((row) =>
                [
                    'schematic_path',
                    'schematic_rect',
                    'schematic_circle'
                ].includes(row.type)
            )

            assert.equal(areas.length >= 2, true)
            for (const area of areas) {
                assert.equal(area.is_filled, filled, source)
                assert.equal(area.fill_color, color, source)
            }
        }
    }
})

test('a curve with a hatch stays empty', () => {
    for (const fill of HATCHES) {
        for (const sheet of [
            symbolSheet(curve(fill)),
            plainSheet(curve(fill))
        ]) {
            assert.equal(curveRows(canonical(sheet))[0].is_filled, false, fill)
            assert.deepEqual(
                drawnCurves(sheet).map((mark) => mark.pass),
                ['stroke'],
                fill
            )
        }
    }
})

test('the area of a curve ends at the straight line through its ends', () => {
    for (const { source, filled, painted } of FILLS) {
        const marks = drawnCurves(symbolSheet(curve(source)))
        const stroke = marks.at(-1)

        assert.deepEqual(
            marks.map((mark) => mark.pass),
            filled ? ['fill', 'stroke'] : ['stroke'],
            source
        )
        // KiCad draws no line along the straight end of the area.
        assert.equal(stroke.d, 'M 46 40 C 48 34 53 35 54 42')
        assert.equal(stroke.fill, 'none')
        assert.equal(stroke.stroke, SYMBOL_INK)
        if (!filled) continue
        assert.equal(marks[0].d, `${stroke.d} Z`)
        assert.equal(marks[0].fill, painted)
        assert.equal(marks[0].stroke, 'none')
    }
})

test('a curve keeps the width, the color, and the pattern of its line', () => {
    const stroke = '(stroke (width 0.4) (type dash) (color 200 0 0 1))'
    const plain = '(stroke (width 0) (type default) (color 0 0 0 0))'
    for (const sheet of [symbolSheet, plainSheet]) {
        const [own] = curveRows(canonical(sheet(curve('', stroke))))
        const [preset] = curveRows(canonical(sheet(curve('', plain))))

        assert.equal(own.stroke_width, 0.4)
        assert.equal(own.is_dashed, true)
        assert.equal(own.stroke_color, 'rgba(200,0,0,1)')
        assert.equal(preset.stroke_width, 0.15)
        assert.equal(preset.is_dashed, false)
        assert.equal(preset.stroke_color, INK)
    }
})

test('a curve turns with its symbol as in KiCad', () => {
    for (const [rotation, mirror, ...expected] of ORIENTATIONS) {
        const sheet = symbolSheet(curve('(fill (type background))'), {
            rotation,
            mirror
        })
        const [{ points }] = curveRows(canonical(sheet))
        const [start, middle, end] = expected.map(([x, y]) => ({
            x: 50 + x,
            y: 40 + y
        }))
        const label = `${rotation} ${mirror}`

        assert.deepEqual(points[0], start, label)
        assert.deepEqual(points[(points.length - 1) / 2], middle, label)
        assert.deepEqual(points.at(-1), end, label)

        const [fill] = drawnCurves(sheet)
        assert.equal(fill.d.startsWith(`M ${start.x} ${start.y} C `), true)
        assert.equal(fill.d.endsWith(` ${end.x} ${end.y} Z`), true, label)
    }
})

test('graphics without a fill state that they are not filled', () => {
    const points = [
        { x: 1, y: 1 },
        { x: 5, y: 1 },
        { x: 5, y: 5 },
        { x: 1, y: 5 }
    ]
    const box = { x: 1, y: 1, width: 4, height: 4 }
    const model = CircuitJsonModelAdapter.fromRendererModel({
        fileName: 'fake.kicad_sch',
        kind: 'schematic',
        schematic: {
            rectangles: [box],
            ellipses: [
                { x: 3, y: 3, radiusX: 2, radiusY: 2 },
                { x: 3, y: 3, radiusX: 2, radiusY: 1 }
            ],
            polygons: [{ points }],
            regions: [{ points }],
            beziers: [{ points }],
            textBoxes: [{ ...box, text: 'Fake' }],
            sheetSymbols: [{ ...box, name: 'Fake' }]
        }
    })
    const areas = model.filter((row) => Object.hasOwn(row, 'is_filled'))

    assert.equal(areas.length, 8)
    for (const area of areas) assert.equal(area.is_filled, false, area.type)
})
