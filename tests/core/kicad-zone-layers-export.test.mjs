// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonModelAdapter } from '../../src/core/circuit-json/CircuitJsonModelAdapter.mjs'
import { KicadParser } from '../../src/extensions.mjs'
import { PcbScene3dBuilder } from '../../src/legacy-scene3d.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const BOX = '(xy 5 40) (xy 13 40) (xy 13 46) (xy 5 46)'
const LAYERS = ['F.SilkS', 'B.SilkS', 'F.Mask', 'F.Fab', 'F.Cu', 'B.Cu']

/**
 * Reads a board with one filled zone on each layer.
 * @returns {object}
 */
function read() {
    const zones = LAYERS.map(
        (layer) => `(zone (net 0) (net_name "") (layer "${layer}")
            (hatch edge 0.5) (fill yes) (polygon (pts ${BOX}))
            (filled_polygon (layer "${layer}") (pts ${BOX})))`
    )
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(zones.join('\n')))
    )
}

test('filled zones beside the copper are printed, not conducting, in 3D', () => {
    const { detail } = PcbScene3dBuilder.build(read())

    assert.deepEqual(
        detail.polygons.map(({ layer }) => layer),
        ['Edge.Cuts', 'F.Cu', 'B.Cu']
    )
    for (const side of ['top', 'bottom']) {
        assert.equal(detail.silkscreen[side].fills.length, 1, side)
    }
})

test('CircuitJSON holds filled zones beside the copper as drawings', () => {
    const rows = CircuitJsonModelAdapter.fromRendererModel(read())
    const elements = Array.isArray(rows) ? rows : rows.model

    assert.deepEqual(
        elements
            .filter(({ type }) => type === 'pcb_copper_pour')
            .map(({ layer }) => layer),
        ['top', 'bottom']
    )
    assert.deepEqual(
        elements
            .filter(({ source_type: source }) => source === 'zone')
            .map(({ source_layer: layer, fill, route }) => [
                layer,
                fill,
                route.length
            ]),
        LAYERS.slice(0, 4).map((layer) => [layer, true, 5])
    )
})
