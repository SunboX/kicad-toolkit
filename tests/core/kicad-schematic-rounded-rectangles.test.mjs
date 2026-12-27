// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser,
    SExpressionParser,
    SExpressionTree
} from '../../src/extensions.mjs'
import { SchematicSvgRenderer } from '../../src/ui/SchematicSvgRenderer.mjs'
import { RoundBox } from '../helpers/RoundBox.mjs'

const { child, children } = SExpressionTree
const ROOT = '00000000-0000-4000-8000-000000000001'

/**
 * Writes a rectangle.
 * @param {number[]} corners First X and Y, second X and Y.
 * @param {string} radius Node with the radius, or nothing.
 * @param {string} [fill] Kind of the fill.
 * @returns {string}
 */
function rectangle([x1, y1, x2, y2], radius, fill = 'none') {
    return `(rectangle (start ${x1} ${y1}) (end ${x2} ${y2}) ${radius}
        (stroke (width 0.2) (type default)) (fill (type ${fill})))`
}

/**
 * Writes a library symbol with one box of 10 x 6 mm and one pin.
 * @param {string} name Name of the symbol.
 * @param {string} radius Node with the radius of the box, or nothing.
 * @returns {string}
 */
function symbol(name, radius) {
    const effects = '(effects (font (size 1.27 1.27)))'
    const [, part] = name.split(':')
    return `(symbol "${name}"
        (property "Reference" "U" (at 0 5 0) ${effects})
        (property "Value" "${part || name}" (at 0 -5 0) ${effects})
        (symbol "${part || name}_0_1"
            ${rectangle([-5, 3, 5, -3], radius, 'background')})
        (symbol "${part || name}_1_1"
            (pin passive line (at -7 0 0) (length 2)
                (name "A" ${effects}) (number "1" ${effects}))))`
}

/**
 * Places a symbol.
 * @param {string} name Name of the symbol.
 * @param {number} number Number of the part.
 * @param {string} at X, Y, and angle.
 * @param {string} [mirror] Node of a mirrored symbol.
 * @returns {string}
 */
function placed(name, number, at, mirror = '') {
    const uuid = `00000000-0000-4000-8000-00000000010${number}`
    const effects = '(effects (font (size 1.27 1.27)))'
    return `(symbol (lib_id "${name}") (at ${at}) ${mirror} (unit 1)
        (in_bom yes) (on_board yes) (uuid "${uuid}")
        (property "Reference" "U${number}" (at ${at}) ${effects})
        (property "Value" "BOX" (at ${at}) ${effects})
        (instances (project "made" (path "/${ROOT}"
            (reference "U${number}") (unit 1)))))`
}

/**
 * Writes a made-up sheet as KiCad 10 stores it.
 * @param {string[]} items Drawings and parts of the sheet.
 * @param {string[]} [symbols] Library symbols.
 * @returns {ArrayBuffer}
 */
function sheet(items, symbols = []) {
    return new TextEncoder().encode(`(kicad_sch (version 20260306)
        (generator "made") (uuid "${ROOT}") (paper "A4")
        (lib_symbols ${symbols.join('\n')}) ${items.join('\n')}
        (sheet_instances (path "/" (page "1"))))`).buffer
}

/**
 * Reads the places, sizes, and radii of all rectangles that a sheet draws.
 * @param {ArrayBuffer} bytes Sheet.
 * @returns {string[]}
 */
function drawn(bytes) {
    const svg = SchematicSvgRenderer.render(
        KicadParser.parseArrayBufferToRendererModel('made.kicad_sch', bytes)
    )
    const outlines = [
        ...svg.matchAll(/<rect class="[^"]*schematic-shape-stroke"[^>]*>/gu)
    ]
    return outlines.map(([tag]) =>
        ['x', 'y', 'width', 'height', 'rx', 'ry']
            .map((name) => tag.match(` ${name}="([^"]*)"`)?.[1] || '-')
            .join(' ')
    )
}

test('rectangles of a sheet and of its symbols have round corners', () => {
    const bytes = sheet(
        [
            rectangle([10, 10, 40, 20], '(radius 3)'),
            rectangle([90, 20, 60, 10], '(radius 3)'),
            rectangle([10, 40, 40, 50], ''),
            placed('Made:Box', 1, '100 60 0'),
            placed('Made:Box', 2, '130 60 90'),
            placed('Made:Box', 3, '160 60 180', '(mirror x)'),
            placed('Made:Sharp', 4, '190 60 0')
        ],
        [symbol('Made:Box', '(radius 2)'), symbol('Made:Sharp', '')]
    )
    assert.deepEqual(drawn(bytes).sort(), [
        '10 10 30 10 3 3',
        '10 40 30 10 - -',
        '127 55 6 10 2 2',
        '155 57 10 6 2 2',
        '185 57 10 6 - -',
        '60 10 30 10 3 3',
        '95 57 10 6 2 2'
    ])
})

test('round corners of a sheet reach at most to the middle of the shorter side', () => {
    const bytes = sheet(
        [
            rectangle([10, 10, 40, 20], '(radius 9)'),
            rectangle([60, 10, 70, 40], '(radius 9)'),
            rectangle([90, 10, 120, 20], '(radius -2)'),
            placed('Made:Box', 1, '100 60 0')
        ],
        [symbol('Made:Box', '(radius 9)')]
    )
    assert.deepEqual(drawn(bytes).sort(), [
        '10 10 30 10 5 5',
        '60 10 10 30 5 5',
        '90 10 30 10 - -',
        '95 57 10 6 3 3'
    ])
})

test('CircuitJSON states the radius of round corners in schematics', () => {
    const radii = (name, bytes) =>
        KicadParser.parseArrayBuffer(name, bytes)
            .filter(({ type }) => type === 'schematic_rect')
            .map(({ width, height, corner_radius }) => [
                width,
                height,
                corner_radius
            ])

    assert.deepEqual(
        radii(
            'made.kicad_sch',
            sheet(
                [
                    rectangle([10, 10, 40, 20], '(radius 3)'),
                    rectangle([10, 40, 40, 50], ''),
                    placed('Made:Box', 1, '100 60 0')
                ],
                [symbol('Made:Box', '(radius 2)')]
            )
        ),
        [
            [30, 10, 3],
            [30, 10, undefined],
            [10, 6, 2]
        ]
    )
    assert.deepEqual(
        radii(
            'made.kicad_sym',
            new TextEncoder().encode(`(kicad_symbol_lib (version 20251024)
                ${symbol('ROUND', '(radius 2)')}
                ${symbol('WIDE', '(radius 9)')}
                ${symbol('SHARP', '')})`).buffer
        ),
        [
            [10, 6, 2],
            [10, 6, 3],
            [10, 6, undefined]
        ]
    )
})

test('exported schematics keep round corners without the radius of KiCad 10', () => {
    const { entries } = CircuitJsonKicadProjectExporter.export(
        KicadParser.parseArrayBuffer(
            'made.kicad_sch',
            sheet(
                [
                    rectangle([10, 10, 40, 20], '(radius 3)'),
                    placed('Made:Box', 1, '100 60 0')
                ],
                [symbol('Made:Box', '(radius 2)')]
            )
        ),
        { projectName: 'made' }
    )
    const text = new TextDecoder().decode(
        entries.find(({ path }) => path.endsWith('.kicad_sch')).bytes
    )
    // Earlier versions of KiCad reject files with a radius.
    assert.doesNotMatch(text, /\(radius /u)

    const root = SExpressionParser.parse(text)
    const outline = (node) =>
        children(child(child(node, 'polyline'), 'pts'), 'xy').map(
            ([, x, y]) => ({ x: Number(x), y: Number(y) })
        )
    new RoundBox([10, 10, 40, 20], 3).check(outline(root))

    const body = child(child(root, 'lib_symbols'), 'symbol')
    new RoundBox([-5, -3, 5, 3], 2).check(outline(body))
    assert.equal(
        child(child(child(body, 'polyline'), 'fill'), 'type')[1],
        'background'
    )
})
