// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadProjectExporter,
    KicadParser
} from '../../src/extensions.mjs'
import { Parser } from '../../src/parser.mjs'

/** Rows of copper that the made-up boards have on every layer. */
const COPPER_TYPES = new Set([
    'pcb_smtpad',
    'pcb_trace',
    'pcb_copper_pour',
    'pcb_copper_text'
])

/**
 * Names the copper layers of a board.
 * @param {number} count Number of copper layers.
 * @returns {string[]}
 */
function layerNames(count) {
    return [
        'F.Cu',
        ...Array.from({ length: count - 2 }, (_, i) => `In${i + 1}.Cu`),
        'B.Cu'
    ]
}

/**
 * Writes a made-up board.
 * @param {number} count Number of copper layers.
 * @param {string} body Items of the board.
 * @returns {string}
 */
function board(count, body) {
    const layers = layerNames(count).map((name) => {
        const place = Number(/^In(\d+)/u.exec(name)?.[1])
        return `(${place || (name === 'F.Cu' ? 0 : 31)} "${name}" signal)`
    })
    return `(kicad_pcb (version 20240108) (generator "pcbnew")
        (general (thickness 1.6)) (paper "A4")
        (layers ${layers.join(' ')} (44 "Edge.Cuts" user))
        (net 0 "")
        ${layerNames(count)
            .map((_, i) => `(net ${i + 1} "N${i + 1}")`)
            .join(' ')}
        (gr_rect (start 0 0) (end 200 40) (stroke (width 0.1) (type solid))
            (fill none) (layer "Edge.Cuts"))
        ${body})`
}

/**
 * Writes a pad, a track, an arc, a zone, and an area for every copper layer,
 * each layer with a net of its own.
 * @param {number} count Number of copper layers.
 * @returns {string}
 */
function copperOnEveryLayer(count) {
    return layerNames(count)
        .map((name, index) => {
            const x = 4 + index * 6
            const net = index + 1
            const area = `(pts (xy ${x} 20) (xy ${x + 3} 20) (xy ${x + 3} 23))`
            return `
            (footprint "Fake:P" (layer "F.Cu") (at ${x + 2} 5)
                (property "Reference" "U${net}" (at 0 0) (layer "F.Fab"))
                (pad "1" smd rect (at 0 0) (size 4 2) (layers "${name}")
                    (net ${net} "N${net}")))
            (segment (start ${x} 5) (end ${x} 12) (width 0.3)
                (layer "${name}") (net ${net}))
            (zone (net ${net}) (net_name "N${net}") (layer "${name}")
                (hatch edge 0.5) (connect_pads (clearance 0.2))
                (min_thickness 0.2) (fill yes) (polygon ${area})
                (filled_polygon (layer "${name}") ${area}))
            (gr_line (start ${x} 30) (end ${x + 2} 30)
                (stroke (width 0.2) (type solid)) (layer "${name}"))
            (gr_poly (pts (xy ${x} 34) (xy ${x + 2} 34) (xy ${x + 2} 36))
                (stroke (width 0) (type solid)) (fill solid) (layer "${name}"))`
        })
        .join('\n')
}

/**
 * Opens a made-up board as an app does, with a check against the schema.
 * @param {string} source Content of the file.
 * @returns {object[]}
 */
function open(source) {
    return Parser.parse({ fileName: 'fake.kicad_pcb', data: source }).model
}

/**
 * Returns the pads without a hole of a board.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {object[]}
 */
function pads(rows) {
    return rows.filter((row) => row.type === 'pcb_smtpad')
}

/**
 * Writes the rows of a board back to KiCad and returns the file.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string}
 */
function written(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'fake'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    return new TextDecoder().decode(bytes)
}

/**
 * Counts the nodes of a board file by their name and copper layers.
 * @param {string} source Content of the file.
 * @returns {Record<string, number>}
 */
function placedCopper(source) {
    const counts = {}
    const items =
        /\((pad|segment|zone|gr_line|gr_poly|via)\b|\(layers?((?: "?[\w*]+\.Cu"?)+)\)/gu
    let name = ''
    for (const [, item, layers] of source
        .replaceAll(/\s+/gu, ' ')
        .matchAll(items)) {
        if (item) name = item
        else if (name) {
            const key = name + layers.replaceAll('"', '')
            counts[key] = (counts[key] || 0) + 1
            name = ''
        }
    }
    return counts
}

test('pads on inner layers keep their size, shape, and corners', () => {
    const shapes = [
        ['rect', '', { shape: 'rect', width: 4, height: 2 }],
        ['circle', '', { shape: 'circle', radius: 2 }],
        ['oval', '', { shape: 'pill', width: 4, height: 2, radius: 1 }],
        [
            'roundrect',
            '(roundrect_rratio 0.25)',
            { shape: 'rect', width: 4, height: 2, corner_radius: 0.5 }
        ]
    ]
    for (const [shape, more, expected] of shapes) {
        const size = shape === 'circle' ? '4 4' : '4 2'
        const rows = pads(
            open(
                board(
                    4,
                    layerNames(4)
                        .map(
                            (layer) => `(footprint "Fake:P" (layer "F.Cu")
                        (at 10 10) (pad "1" smd ${shape} (at 0 0)
                            (size ${size}) (layers "${layer}") ${more}))`
                        )
                        .join('\n')
                )
            )
        )
        assert.deepEqual(
            rows.map(({ layer }) => layer),
            ['top', 'inner1', 'inner2', 'bottom']
        )
        for (const row of rows) {
            assert.deepEqual(
                Object.fromEntries(
                    Object.keys(expected).map((key) => [key, row[key]])
                ),
                expected,
                shape + ' on ' + row.layer
            )
        }
    }
})

test('pads on inner layers of a library part keep their size', () => {
    const rows = KicadParser.parseArrayBuffer(
        'fake.kicad_mod',
        new TextEncoder().encode(`(footprint "P" (version 20240108)
            (layer "F.Cu")
            (pad "1" smd rect (at 0 0) (size 4 2) (layers "In1.Cu"))
            (pad "2" smd rect (at 9 0) (size 4 2) (layers "In12.Cu")))`).buffer
    )

    assert.deepEqual(
        pads(rows).map((row) => [
            row.layer,
            row.width,
            row.height,
            row.source_layers
        ]),
        [
            ['inner1', 4, 2, ['In1.Cu']],
            ['inner8', 4, 2, ['In12.Cu']]
        ]
    )
})

for (const count of [4, 10, 12, 32]) {
    test(`a board with ${count} copper layers opens with all copper inside or outside as in the file`, () => {
        const rows = open(board(count, copperOnEveryLayer(count)))
        const expected = layerNames(count).map((name) => {
            const place = Number(/^In(\d+)/u.exec(name)?.[1])
            if (place) return 'inner' + Math.min(place, 8)
            return name === 'F.Cu' ? 'top' : 'bottom'
        })

        assert.equal(
            rows.find(({ type }) => type === 'pcb_board').num_layers,
            count
        )
        for (const type of [
            'pcb_smtpad',
            'pcb_port',
            'pcb_trace',
            'pcb_copper_pour'
        ]) {
            // The zones, the pads, and the tracks come layer by layer, and so
            // do the drawn lines and areas after them.
            const layers = rows
                .filter((row) => row.type === type)
                .map(
                    (row) => row.layer || row.layers?.[0] || row.route[0].layer
                )
            const isTwice = type === 'pcb_trace' || type === 'pcb_copper_pour'
            assert.deepEqual(
                layers,
                isTwice ? [...expected, ...expected] : expected,
                type
            )
        }
        for (const row of pads(rows)) {
            assert.deepEqual([row.width, row.height], [4, 2])
        }
    })

    test(`the copper of ${count} layers comes back to its KiCad layer with its net`, () => {
        const source = board(count, copperOnEveryLayer(count))
        const content = written(open(source))
        const counts = placedCopper(content)

        assert.deepEqual(counts, placedCopper(source))
        const again = open(content)
        const nets = new Map(
            again
                .filter(({ type }) => type === 'source_net')
                .map((net) => [net.source_net_id, net.name])
        )
        assert.deepEqual(
            Object.fromEntries(
                pads(again).map((row) => [
                    nets.get(row.source_net_id),
                    row.source_layers
                ])
            ),
            Object.fromEntries(
                layerNames(count).map((name, index) => [
                    `N${index + 1}`,
                    [name]
                ])
            )
        )
    })
}

test('deep layers state their KiCad layer, other ones do not need to', () => {
    const rows = open(board(12, copperOnEveryLayer(12)))
    const zones = rows.filter(
        (row) => row.type === 'pcb_copper_pour' && row.net_name
    )
    const points = rows
        .filter((row) => row.type === 'pcb_trace' && row.source_trace_id)
        .map((row) => row.route[0])

    for (const places of [zones, points]) {
        assert.deepEqual(
            places.map((row) => row.source_layer),
            [...Array(9).fill(undefined), 'In9.Cu', 'In10.Cu', undefined]
        )
    }
})

test('vias without a trace keep their own net or stay unassigned', () => {
    const rows = open(
        board(
            4,
            `(via (at 5 10) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 2))
            (via blind (at 10 10) (size 0.6) (drill 0.3) (layers "F.Cu" "In1.Cu")
                (net 1))
            (via (at 15 10) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 0))`
        )
    )
    const nets = new Map(
        rows
            .filter((row) => row.type === 'source_net')
            .map((net) => [net.source_net_id, net.name])
    )
    const vias = rows.filter((row) => row.type === 'pcb_via')

    assert.equal(
        rows.some((row) => row.type === 'pcb_trace'),
        false
    )
    assert.deepEqual(
        vias.map((via) => nets.get(via.source_net_id)),
        ['N2', 'N1', undefined]
    )
    assert.equal(Object.hasOwn(vias[2], 'source_net_id'), false)
})

test('buried vias between deep layers stay and come back', () => {
    const source = board(
        14,
        `(segment (start 10 10) (end 20 10) (width 0.3) (layer "In9.Cu") (net 1))
        (via blind (at 20 10) (size 0.6) (drill 0.3) (layers "In9.Cu" "In11.Cu")
            (net 1))
        (segment (start 20 10) (end 20 20) (width 0.3) (layer "In11.Cu") (net 1))
        (via blind (at 20 20) (size 0.6) (drill 0.3) (layers "In11.Cu" "B.Cu")
            (net 1))
        (segment (start 20 20) (end 30 20) (width 0.3) (layer "B.Cu") (net 1))`
    )
    const rows = open(source)
    const traces = rows.filter(({ type }) => type === 'pcb_trace')

    assert.equal(traces.length, 1)
    assert.deepEqual(
        traces[0].route
            .filter((point) => point.route_type === 'via')
            .map((via) => [via.from_layer, via.to_layer, via.source_layers]),
        [
            ['inner8', 'inner8', ['In9.Cu', 'In11.Cu']],
            ['inner8', 'bottom', ['In11.Cu', 'B.Cu']]
        ]
    )
    assert.deepEqual(
        rows
            .filter(({ type }) => type === 'pcb_via')
            .map((via) => [via.layers, via.source_layers]),
        [
            [['inner8'], ['In9.Cu', 'In11.Cu']],
            [
                ['inner8', 'bottom'],
                ['In11.Cu', 'B.Cu']
            ]
        ]
    )
    assert.deepEqual(placedCopper(written(rows)), placedCopper(source))
})

test('keepouts on deep layers come back to all of their layers', () => {
    const rows = open(
        board(
            12,
            `(zone (net 0) (net_name "") (layers "*.Cu" "Edge.Cuts") (hatch edge 0.5)
                (connect_pads (clearance 0)) (min_thickness 0.25)
                (keepout (tracks not_allowed) (vias not_allowed)
                    (pads allowed) (copperpour allowed) (footprints allowed))
                (fill (thermal_gap 0.5) (thermal_bridge_width 0.5))
                (polygon (pts (xy 5 5) (xy 9 5) (xy 9 9) (xy 5 9))))`
        )
    )
    const keepout = rows.find(({ type }) => type === 'pcb_keepout')

    assert.deepEqual(keepout.layers, [
        'top',
        ...Array.from({ length: 8 }, (_, index) => 'inner' + (index + 1)),
        'bottom'
    ])
    assert.deepEqual(keepout.source_layers, [...layerNames(12), 'Edge.Cuts'])
    const back = open(written(rows)).find(({ type }) => type === 'pcb_keepout')
    assert.deepEqual(back.source_layers, keepout.source_layers)
})

test('copper of inner layers without KiCad names is written inside of the board', () => {
    const content = written([
        {
            type: 'pcb_board',
            pcb_board_id: 'board',
            center: { x: 0, y: 0 },
            width: 20,
            height: 20,
            num_layers: 4
        },
        { type: 'source_component', source_component_id: 's', name: 'U1' },
        {
            type: 'pcb_component',
            pcb_component_id: 'c',
            source_component_id: 's',
            center: { x: 0, y: 0 },
            layer: 'top',
            rotation: 0,
            width: 4,
            height: 2
        },
        {
            type: 'pcb_smtpad',
            pcb_smtpad_id: 'p',
            pcb_component_id: 'c',
            layer: 'inner2',
            shape: 'rect',
            x: 0,
            y: 0,
            width: 4,
            height: 2,
            port_hints: ['1']
        }
    ])

    assert.deepEqual(placedCopper(content), { 'pad In2.Cu': 1 })
})

test('no made-up board has inner copper on its outside', () => {
    const rows = open(board(32, copperOnEveryLayer(32)))
    const outside = rows.filter(
        (row) =>
            COPPER_TYPES.has(row.type) &&
            ['top', 'bottom'].includes(row.layer || row.route?.[0].layer)
    )

    // One pad, two traces, and two areas on each of the two sides.
    assert.equal(outside.length, 10)
})
