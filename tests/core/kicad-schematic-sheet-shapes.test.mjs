// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { KicadSchematicParser } from '../../src/core/kicad/KicadSchematicParser.mjs'
import { Parser } from '../../src/parser.mjs'
import { SchematicSvgRenderer } from '../../src/ui/SchematicSvgRenderer.mjs'

const BODY_COLOR = 'var(--schematic-fill-color)'
const RULE_AREA_INK = 'var(--schematic-alert-color)'
const SHEET_INK = 'var(--schematic-default-ink-color)'
const SHEET_LINE_INK = 'var(--schematic-accent-ink-color)'
const SYMBOL_INK = 'var(--schematic-power-color)'
const CANONICAL_INK = '#1f2430'
const GREEN = 'rgba(40,160,60,0.5)'
const RED = 'rgba(200,30,30,1)'

const STROKE = '(stroke (width 0.2) (type default) (color 0 0 0 0))'
const RED_STROKE = '(stroke (width 0.2) (type default) (color 200 30 30 1))'
const GREEN_FILL = '(fill (type color) (color 40 160 60 0.5))'
// What KiCad stores for a fill with a color of its own when none was chosen.
const UNCHOSEN_FILL = '(fill (type color) (color 0 0 0 0))'
const HATCHES = ['hatch', 'reverse_hatch', 'cross_hatch']

const CORNERS = '(xy 1 1) (xy 9 1) (xy 9 5)'
const CORNER_PATHS = {
    sheet: 'M 1 1 L 9 1 L 9 5',
    symbol: 'M 51 39 L 59 39 L 59 35'
}

// Every shape that has an area. The arc and the curve have two ends.
const SHAPES = {
    polyline: `(polyline (pts ${CORNERS} (xy 1 1)) @)`,
    rectangle: '(rectangle (start 1 1) (end 9 5) @)',
    circle: '(circle (center 5 3) (radius 2) @)',
    arc: '(arc (start 1 3) (mid 3 1) (end 5 3) @)',
    bezier: '(bezier (pts (xy 1 1) (xy 3 4) (xy 5 4) (xy 9 1)) @)'
}

/**
 * Gives a fake shape its stroke and its fill.
 * @param {string} shape Shape source with a mark for its style.
 * @param {string} fill Fill node.
 * @param {string} [stroke] Stroke node.
 * @returns {string}
 */
function styled(shape, fill, stroke = STROKE) {
    return shape.replace('@', `${stroke} ${fill}`)
}

/**
 * Builds a fake polyline.
 * @param {string} points Point nodes.
 * @param {string} fill Fill node.
 * @param {string} [stroke] Stroke node.
 * @returns {string}
 */
function polyline(points, fill, stroke = STROKE) {
    return styled(`(polyline (pts ${points}) @)`, fill, stroke)
}

/**
 * Builds a fake rule area.
 * @param {string} [fill] Fill node.
 * @param {string} [stroke] Stroke node.
 * @param {string} [points] Point nodes.
 * @returns {string}
 */
function ruleArea(
    fill = '(fill (type none))',
    stroke = '(stroke (width 0) (type dash))',
    points = CORNERS
) {
    return `(rule_area (exclude_from_sim no) (in_bom yes) (on_board yes)
        (dnp no) ${polyline(points, fill, stroke)})`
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
 * Builds a fake sheet that places one symbol.
 * @param {string} graphics Graphics of the symbol.
 * @param {string} [others] Graphics of the sheet.
 * @returns {string}
 */
function symbolSheet(graphics, others = '') {
    return `(kicad_sch (version 20260306) (paper "A4")
        (lib_symbols
            (symbol "Fake:PART" (symbol "PART_0_1" ${graphics})))
        ${others}
        (symbol (lib_id "Fake:PART") (at 50 40 0) (unit 1) (uuid "fake-part")
            (property "Reference" "U1" (at 50 30 0))
            (property "Value" "PART" (at 50 50 0))))`
}

/**
 * Draws a fake sheet.
 * @param {string} source Sheet source.
 * @returns {string}
 */
function draw(source) {
    return SchematicSvgRenderer.render(
        KicadSchematicParser.parse(source, { fileName: 'fake.kicad_sch' })
    )
}

/**
 * Draws a fake sheet and returns the marks of its shapes in paint order.
 * @param {string} source Sheet source.
 * @returns {Record<string, string>[]}
 */
function marks(source) {
    return [
        ...draw(source).matchAll(
            /<\w+ class="schematic-([\w-]+) schematic-shape-(\w+)"([^>]*)>/g
        )
    ].map(([, shape, pass, attributes]) => ({
        shape,
        pass,
        ...Object.fromEntries(
            [...attributes.matchAll(/([\w-]+)="([^"]*)"/g)].map(
                ([, name, value]) => [name, value]
            )
        )
    }))
}

/**
 * Returns the passes in which the shapes of a fake sheet are painted.
 * @param {string} source Sheet source.
 * @returns {string[]}
 */
function passes(source) {
    return marks(source).map((mark) => mark.pass)
}

/**
 * Draws a fake sheet and names its shapes and wires in paint order.
 * @param {string} source Sheet source.
 * @returns {string[]}
 */
function paintOrder(source) {
    return [
        ...draw(source).matchAll(
            /<\w+ class="schematic-(\S+?)(?: schematic-shape-(\w+))?"/g
        )
    ]
        .filter(([, mark, pass]) => pass || mark === 'line')
        .map(([, mark, pass]) => [mark, pass].filter(Boolean).join(' '))
}

/**
 * Opens a fake sheet and returns the CircuitJSON rows of its areas.
 * @param {string} source Sheet source.
 * @returns {object[]}
 */
function areaRows(source) {
    return Parser.parse({
        fileName: 'fake.kicad_sch',
        data: source
    }).model.filter((row) => Object.hasOwn(row, 'is_filled'))
}

/**
 * Checks that the lines of a hatch lie where they are expected.
 * @param {string} path Path of the hatch.
 * @param {number[][]} expected Ends of the lines as x and y.
 * @returns {void}
 */
function assertLines(path, expected) {
    const lines = path
        .split('M')
        .slice(1)
        .map((line) => {
            const [x1, y1, x2, y2] = line.match(/-?[\d.]+/g).map(Number)
            return x1 < x2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1]
        })
        .sort((left, right) => left[0] - right[0] || left[1] - right[1])
    const sorted = [...expected].sort(
        (left, right) => left[0] - right[0] || left[1] - right[1]
    )

    assert.equal(lines.length, sorted.length, path)
    for (const [index, line] of lines.entries()) {
        for (const [place, value] of line.entries()) {
            assert.ok(Math.abs(value - sorted[index][place]) < 0.02, path)
        }
    }
}

test('a rule area is drawn red, dashed, and closed', () => {
    for (const points of [CORNERS, `${CORNERS} (xy 1 1)`]) {
        const [outline, ...others] = marks(
            plainSheet(ruleArea(undefined, undefined, points))
        )

        assert.equal(others.length, 0)
        assert.equal(outline.shape, 'rule-area')
        assert.equal(outline.pass, 'stroke')
        assert.equal(outline.d, `${CORNER_PATHS.sheet} L 1 1 Z`)
        assert.equal(outline.fill, 'none')
        assert.equal(outline.stroke, RULE_AREA_INK)
        assert.equal(outline['stroke-width'], '0.15')
        // KiCad draws dashes of 11 and gaps of 4 stroke widths.
        assert.equal(outline['stroke-dasharray'], '1.65 0.6')
        assert.equal(outline['stroke-linecap'], 'round')
    }
})

test('a rule area keeps the stroke that its file names', () => {
    const drawn = (stroke) =>
        marks(plainSheet(ruleArea('(fill (type none))', stroke)))
    const [dotted] = drawn('(stroke (width 0.5) (type dot))')
    const [solid] = drawn(
        '(stroke (width 0.3) (type solid) (color 200 30 30 1))'
    )

    assert.equal(dotted['stroke-width'], '0.5')
    assert.equal(dotted['stroke-dasharray'], '0.1 2')
    assert.equal(solid['stroke-width'], '0.3')
    assert.equal(solid['stroke-dasharray'], undefined)
    assert.equal(solid.stroke, RED)
    assert.deepEqual(drawn('(stroke (width -1) (type dash))'), [])
})

test('a rule area is filled only when its color is known', () => {
    const redDash = '(stroke (width 0) (type dash) (color 200 30 30 1))'
    const cases = [
        { fill: '(fill (type none))' },
        { fill: '(fill (type outline))' },
        { fill: UNCHOSEN_FILL },
        ...HATCHES.map((type) => ({ fill: `(fill (type ${type}))` })),
        { fill: '(fill (type background))', painted: BODY_COLOR },
        { fill: GREEN_FILL, painted: GREEN, color: GREEN },
        {
            fill: '(fill (type outline))',
            stroke: redDash,
            painted: RED,
            color: RED
        }
    ]
    for (const { fill, stroke, painted, color } of cases) {
        const source = plainSheet(ruleArea(fill, stroke))
        const areas = marks(source).filter((mark) => mark.pass !== 'stroke')
        const [row] = areaRows(source)

        assert.deepEqual(
            areas.map((mark) => mark.fill),
            painted ? [painted] : [],
            fill
        )
        assert.equal(row.is_filled, Boolean(painted), fill)
        assert.equal(row.fill_color, color, fill)
    }
})

test('the outline of a rule area lies above the symbols and below the wires', () => {
    const wire = '(wire (pts (xy 1 1) (xy 9 1)) (stroke (width 0)))'
    const order = paintOrder(
        symbolSheet(
            styled(SHAPES.rectangle, '(fill (type outline))'),
            ruleArea() + wire
        )
    )

    assert.deepEqual(order, [
        'rect fill',
        'rect stroke',
        'rule-area stroke',
        'line'
    ])
})

test('the fills and hatches of sheet shapes lie below the symbols', () => {
    const redStroke = '(stroke (width 0) (type dash) (color 200 30 30 1))'
    const order = paintOrder(
        symbolSheet(
            styled(SHAPES.rectangle, '(fill (type background))'),
            [
                styled(SHAPES.circle, '(fill (type cross_hatch))'),
                styled(SHAPES.polyline, '(fill (type outline))'),
                styled(SHAPES.arc, GREEN_FILL),
                ruleArea('(fill (type background))'),
                ruleArea('(fill (type outline))', redStroke)
            ].join(' ')
        )
    )

    const below = order.slice(0, order.indexOf('rect fill'))

    assert.deepEqual(below.slice(0, 2), ['rule-area fill', 'rule-area fill'])
    assert.deepEqual(below.slice(2).sort(), [
        'arc fill',
        'hatch hatch',
        'polygon fill'
    ])
    assert.equal(order.filter((mark) => mark.endsWith(' fill')).length, 5)
})

test('CircuitJSON closes a rule area and names its color', () => {
    for (const points of [CORNERS, `${CORNERS} (xy 1 1)`]) {
        const [row, ...others] = areaRows(
            symbolSheet('', ruleArea(undefined, undefined, points))
        )

        assert.equal(others.length, 0)
        assert.equal(row.type, 'schematic_path')
        assert.deepEqual(row.points, [
            { x: 1, y: 1 },
            { x: 9, y: 1 },
            { x: 9, y: 5 },
            { x: 1, y: 1 }
        ])
        assert.equal(row.stroke_color, '#ff0000')
        assert.equal(row.is_dashed, true)
        assert.equal(row.is_filled, false)
        // It surrounds symbols and is a part of none of them.
        assert.equal(row.schematic_component_id, undefined)
    }
})

test('the stroke of a filled open polyline stays open', () => {
    const fills = {
        '(fill (type outline))': [SHEET_LINE_INK, SYMBOL_INK],
        '(fill (type background))': [BODY_COLOR, BODY_COLOR],
        [GREEN_FILL]: [GREEN, GREEN]
    }
    for (const [fill, [onSheet, inSymbol]] of Object.entries(fills)) {
        for (const [source, path, painted] of [
            [plainSheet(polyline(CORNERS, fill)), CORNER_PATHS.sheet, onSheet],
            [
                symbolSheet(polyline(CORNERS, fill)),
                CORNER_PATHS.symbol,
                inSymbol
            ]
        ]) {
            const [area, stroke, ...others] = marks(source)

            assert.equal(others.length, 0)
            // The area reaches the straight line between the ends.
            assert.equal(area.pass, 'fill')
            assert.equal(area.d, `${path} Z`)
            assert.equal(area.fill, painted)
            assert.equal(area.stroke, 'none')
            assert.equal(stroke.pass, 'stroke')
            assert.equal(stroke.d, path)
            assert.equal(stroke['stroke-linecap'], 'round')
        }
    }
})

test('an open polyline without a fill stays open on the sheet', () => {
    for (const fill of ['', '(fill (type none))']) {
        const [stroke, ...others] = marks(plainSheet(polyline(CORNERS, fill)))

        assert.equal(others.length, 0)
        assert.equal(stroke.pass, 'stroke')
        assert.equal(stroke.d, CORNER_PATHS.sheet)
        assert.equal(stroke['stroke-linecap'], 'round')
    }
})

test('a polyline is closed where its last point meets the first', () => {
    // KiCad keeps places in steps of 0.0001 mm.
    const ends = [
        ['(xy 1 1)', true],
        ['(xy 1.00004 1)', true],
        ['(xy 1.0004 1)', false],
        ['(xy 1 1.01)', false]
    ]
    for (const [end, closed] of ends) {
        for (const fill of ['(fill (type none))', '(fill (type background))']) {
            const source = plainSheet(polyline(`${CORNERS} ${end}`, fill))
            const stroke = marks(source).at(-1)

            assert.equal(stroke.pass, 'stroke')
            assert.equal(stroke.d.endsWith(' Z'), closed, end)
        }
    }
})

test('a filled polyline with two points is a line with round ends', () => {
    const source = symbolSheet(
        polyline('(xy 1 1) (xy 9 1)', '(fill (type background))')
    )
    const stroke = marks(source).at(-1)

    assert.equal(stroke.pass, 'stroke')
    assert.equal(stroke.d, 'M 51 39 L 59 39')
    assert.equal(stroke['stroke-linecap'], 'round')
})

test('a fill without a chosen color takes the color of its layer', () => {
    for (const [name, shape] of Object.entries(SHAPES)) {
        // The color of the outline does not change it.
        for (const stroke of [STROKE, RED_STROKE]) {
            const graphics = styled(shape, UNCHOSEN_FILL, stroke)
            const onSheet = marks(plainSheet(graphics))
            const inSymbol = marks(symbolSheet(graphics))

            assert.equal(onSheet[0].pass, 'fill', name)
            assert.equal(
                onSheet[0].fill,
                name === 'polyline' ? SHEET_LINE_INK : SHEET_INK,
                name
            )
            assert.equal(inSymbol[0].pass, 'fill', name)
            assert.equal(inSymbol[0].fill, SYMBOL_INK, name)
            for (const row of [
                ...areaRows(plainSheet(graphics)),
                ...areaRows(symbolSheet(graphics))
            ]) {
                assert.equal(row.is_filled, true, name)
                assert.equal(row.fill_color, CANONICAL_INK, name)
            }
        }
    }
})

test('a text box without a chosen fill color takes the color of its layer', () => {
    const box = (fill) =>
        plainSheet(`(text_box "Fake" (at 5 5 0) (size 20 8)
            (margins 1 1 1 1) ${RED_STROKE} ${fill}
            (effects (font (size 1.27 1.27)) (justify left top)))`)
    const painted = (fill) =>
        draw(box(fill)).match(
            /<rect class="schematic-text-box-frame"[^>]* fill="([^"]*)"/
        )[1]

    assert.equal(painted(UNCHOSEN_FILL), SHEET_INK)
    assert.equal(areaRows(box(UNCHOSEN_FILL))[0].is_filled, true)
    for (const type of HATCHES) {
        assert.equal(painted(`(fill (type ${type}))`), 'none')
        assert.equal(areaRows(box(`(fill (type ${type}))`))[0].is_filled, false)
    }
})

test('only four zeros mean that no fill color was chosen', () => {
    const painted = (color) =>
        marks(
            plainSheet(
                styled(SHAPES.rectangle, `(fill (type color) (color ${color}))`)
            )
        )[0].fill

    assert.equal(painted('0 0 0 1'), 'rgba(0,0,0,1)')
    assert.equal(painted('0 0 0 0.5'), 'rgba(0,0,0,0.5)')
    assert.equal(painted('10 20 30 0'), 'rgba(10,20,30,0)')
})

test('hatches are lines within the rectangles and circles of a sheet', () => {
    // The places of the lines are those of the export of KiCad 10. The lines
    // of a cross hatch are further apart than those of the single hatches.
    const rectangle = {
        source: '(rectangle (start 10 11) (end 22.5 18) @)',
        hatch: [
            [10, 14, 13, 11],
            [10, 18, 17, 11],
            [14, 18, 21, 11],
            [18, 18, 22.5, 13.5],
            [22, 18, 22.5, 17.5]
        ],
        reverse_hatch: [
            [19, 11, 22.5, 14.5],
            [15, 11, 22, 18],
            [11, 11, 18, 18],
            [10, 14, 14, 18]
        ],
        cross_hatch: [
            [10, 12.557, 11.557, 11],
            [10.214, 18, 17.214, 11],
            [15.87, 18, 22.5, 11.37],
            [21.527, 18, 22.5, 17.027],
            [22.243, 11, 22.5, 11.257],
            [16.586, 11, 22.5, 16.914],
            [10.929, 11, 17.929, 18],
            [10, 15.728, 12.272, 18]
        ]
    }
    const rounded = {
        source: '(rectangle (start 10 11) (end 22.5 18) (radius 3) @)',
        hatch: [
            [10, 14, 13, 11],
            [10.878, 17.122, 17, 11],
            [14, 18, 20.733, 11.267],
            [18, 18, 22.466, 13.534]
        ],
        reverse_hatch: [
            [19, 11, 22.5, 14.5],
            [15, 11, 21.357, 17.357],
            [11.44, 11.44, 18, 18],
            [10, 14, 14, 18]
        ],
        cross_hatch: [
            [10.99, 17.224, 17.213, 11],
            [15.87, 18, 21.798, 12.072],
            [16.586, 11, 22.092, 16.506],
            [11.395, 11.466, 17.929, 18],
            [10.127, 15.854, 12.146, 17.873]
        ]
    }
    const circle = {
        source: '(circle (center 40 20) (radius 5) @)',
        hatch: [
            [35.085, 20.915, 40.915, 15.085],
            [36.464, 23.536, 43.536, 16.464],
            [39.085, 24.915, 44.915, 19.085]
        ],
        reverse_hatch: [
            [39.085, 15.085, 44.915, 20.915],
            [36.464, 16.464, 43.536, 23.536],
            [35.085, 19.085, 40.915, 24.915]
        ],
        cross_hatch: [
            [35.185, 21.312, 41.312, 15.185],
            [37.721, 24.433, 44.433, 17.721],
            [37.988, 15.431, 44.569, 22.012],
            [35.284, 18.384, 41.616, 24.716]
        ]
    }
    for (const { source, ...hatches } of [rectangle, rounded, circle]) {
        for (const [type, lines] of Object.entries(hatches)) {
            const drawn = marks(
                plainSheet(styled(source, `(fill (type ${type}))`))
            )

            assert.deepEqual(
                drawn.map((mark) => mark.pass),
                ['hatch', 'stroke'],
                type
            )
            assertLines(drawn[0].d, lines)
        }
    }
})

test('a hatch takes its color and its width from the stroke', () => {
    const drawn = (stroke) =>
        marks(
            plainSheet(
                styled(
                    '(rectangle (start 10 11) (end 22.5 18) @)',
                    '(fill (type hatch) (color 40 160 60 1))',
                    stroke
                )
            )
        ).find((mark) => mark.pass === 'hatch')
    const preset = drawn('(stroke (width 0) (type dash) (color 0 0 0 0))')
    const own = drawn(RED_STROKE)

    assert.equal(preset.stroke, SHEET_INK)
    assert.equal(preset.fill, 'none')
    assert.equal(preset['stroke-opacity'], '0.4')
    assert.equal(preset['stroke-width'], '0.075')
    assert.equal(preset['stroke-dasharray'], undefined)
    // The default stroke of KiCad is 0.1524 mm wide, and the lines are 20 of
    // these widths apart.
    assertLines(preset.d, [
        [10, 11.336, 10.336, 11],
        [10, 14.384, 13.384, 11],
        [10, 17.432, 16.432, 11],
        [12.48, 18, 19.48, 11],
        [15.528, 18, 22.5, 11.028],
        [18.576, 18, 22.5, 14.076],
        [21.624, 18, 22.5, 17.124]
    ])
    assert.equal(own.stroke, RED)
    assert.equal(own['stroke-width'], '0.1')
    // Without an outline there is nothing to hatch with.
    assert.equal(drawn('(stroke (width -1) (type default))'), undefined)
})

test('a large shape with a thin stroke has at most 100 lines along a side', () => {
    const [{ d }] = marks(
        plainSheet(
            styled(
                '(rectangle (start 10 11) (end 260 21) @)',
                '(fill (type hatch))',
                '(stroke (width 0.05) (type default))'
            )
        )
    )

    const levels = d
        .split('M')
        .slice(1)
        .map((line) => line.match(/[\d.]+/g).map(Number))
        .map(([x, y]) => x + y)
        .sort((left, right) => left - right)

    // 250 mm / 100 are more than 20 stroke widths.
    assert.equal(levels.length, 104)
    for (const [index, level] of levels.entries()) {
        assert.ok(Math.abs(level - (index + 9) * 2.5) < 0.01, String(level))
    }
})

test('hatches leave every other shape and every symbol empty', () => {
    const others = [
        SHAPES.polyline,
        SHAPES.arc,
        SHAPES.bezier,
        `(polyline (pts ${CORNERS}) @)`
    ]
    for (const type of HATCHES) {
        const fill = `(fill (type ${type}) (color 40 160 60 1))`
        for (const source of [
            ...others.map((shape) => plainSheet(styled(shape, fill))),
            plainSheet(ruleArea(fill)),
            ...[...Object.values(SHAPES), ...others].map((shape) =>
                symbolSheet(styled(shape, fill))
            )
        ]) {
            assert.deepEqual(passes(source), ['stroke'], source)
        }
    }
})

test('CircuitJSON does not state a hatched area as filled', () => {
    for (const type of HATCHES) {
        const fill = `(fill (type ${type}) (color 40 160 60 1))`
        const graphics = Object.values(SHAPES)
            .map((shape) => styled(shape, fill))
            .join(' ')
        const onSheet = areaRows(plainSheet(graphics + ruleArea(fill)))
        const inSymbol = areaRows(symbolSheet(graphics))

        // An arc has no field for a fill.
        assert.equal(onSheet.length, 5)
        assert.equal(inSymbol.length, 4)
        for (const row of [...onSheet, ...inSymbol]) {
            assert.equal(row.is_filled, false, row.type)
            assert.equal(row.fill_color, undefined, row.type)
        }
    }
})
