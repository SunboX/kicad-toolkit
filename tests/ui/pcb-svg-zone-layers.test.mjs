// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    KicadParser,
    KicadPcbRegionSemanticsBuilder,
    KicadPlainSvgRenderer
} from '../../src/extensions.mjs'
import { PcbInteractionIndex } from '../../src/ui/PcbInteractionIndex.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const BOX = '(xy 5 40) (xy 13 40) (xy 13 46) (xy 5 46)'
const HOLE = '(xy 7 42) (xy 7 44) (xy 9 44) (xy 9 42)'

/**
 * Writes a filled zone.
 * @param {string[]} layers Layers of the zone.
 * @param {string} [net] Name of its net.
 * @returns {string}
 */
function zone(layers, net = '') {
    const names = layers.map((layer) => `"${layer}"`).join(' ')
    const areas = layers.map(
        (layer) => `(filled_polygon (layer "${layer}") (pts ${BOX}))`
    )
    return `(zone (net ${net ? 1 : 0}) (net_name "${net}")
        (${layers.length > 1 ? 'layers' : 'layer'} ${names})
        (hatch edge 0.5) (min_thickness 0.25) (fill yes (thermal_gap 0.5))
        (polygon (pts ${BOX})) ${areas.join(' ')})`
}

/**
 * Reads a made-up board.
 * @param {string} nodes KiCad nodes.
 * @returns {object}
 */
function read(nodes) {
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes))
    )
}

/**
 * Lists the filled shapes of a drawing without the keys that name them.
 * @param {object} model Board.
 * @param {'front' | 'back'} side Side to look at.
 * @returns {string[]}
 */
function areas(model, side) {
    const svg = KicadPlainSvgRenderer.renderPcb(model, {
        side,
        includeOppositeCopper: true
    })
    return (svg.match(/<path class="pcb-(?:zone|drawing)[^>]*\/>/gu) || []).map(
        (shape) =>
            shape
                .replace(' pcb-drawing--zone', '')
                .replace(/ data-(?:element-key|primitive-id)="[^"]*"/gu, '')
    )
}

for (const [layer, side] of [
    ['F.SilkS', 'front'],
    ['B.SilkS', 'back'],
    ['F.Mask', 'front'],
    ['B.Mask', 'back']
]) {
    test(`a filled zone on ${layer} looks like a polygon drawn there`, () => {
        const filled = read(zone([layer]))
        const drawn = read(
            `(gr_poly (pts ${BOX}) (stroke (width 0) (type solid)) (fill solid) (layer "${layer}"))`
        )
        const other = side === 'front' ? 'back' : 'front'

        assert.equal(areas(filled, side).length, 1)
        assert.deepEqual(areas(filled, side), areas(drawn, side))
        assert.deepEqual(areas(filled, other), [])
    })
}

test('a zone on both silkscreens shows only the one of its side', () => {
    const model = read(zone(['F.SilkS', 'B.SilkS']))

    for (const [side, layer] of [
        ['front', 'F.SilkS'],
        ['back', 'B.SilkS']
    ]) {
        const [area, ...rest] = areas(model, side)
        assert.match(area, new RegExp(`data-layer="${layer}"`, 'u'))
        assert.match(area, /data-layer-role="silkscreen"/u)
        assert.deepEqual(rest, [])
    }
})

test('a page can tell filled zones beside the copper from drawn shapes', () => {
    const svg = KicadPlainSvgRenderer.renderPcb(read(zone(['F.SilkS'])))

    assert.match(
        svg,
        /class="pcb-drawing pcb-drawing--silk pcb-drawing--zone"/u
    )
})

test('zones on copper stay copper areas with their net', () => {
    const model = read(zone(['F.Cu', 'B.Cu'], 'A'))

    for (const side of ['front', 'back']) {
        const shapes = areas(model, side)
        assert.equal(shapes.length, 2)
        for (const shape of shapes) {
            assert.match(shape, /^<path class="pcb-zone"/u)
            assert.match(shape, /data-material="copper"/u)
        }
    }
    assert.deepEqual(
        model.pcb.polygons
            .slice(1)
            .map(({ layer, netName }) => [layer, netName]),
        [
            ['F.Cu', 'A'],
            ['B.Cu', 'A']
        ]
    )
})

test('only zones on copper count as copper', () => {
    const layers = ['F.SilkS', 'B.Mask', 'F.Fab', 'F.Cu']
    const model = read(layers.map((layer) => zone([layer])).join('\n'))
    const zones = PcbInteractionIndex.build(model).filter(
        ({ type }) => type === 'zone'
    )
    const { summary, zones: rows } = KicadPcbRegionSemanticsBuilder.build(
        model.pcb
    )

    assert.deepEqual(
        zones.map(({ layerKeys }) => layerKeys),
        [['F.Cu']]
    )
    assert.deepEqual(
        model.pcb.polygons.map(({ layer }) => layer),
        ['Edge.Cuts', 'F.Cu']
    )
    assert.equal(model.pcb.statistics.zoneCount, 1)
    assert.equal(summary.copperZoneCount, 1)
    assert.deepEqual(
        rows.map(({ kind }) => kind),
        ['graphic-zone', 'graphic-zone', 'graphic-zone', 'copper-zone']
    )
})

test('a zone beside the copper keeps its holes', () => {
    const model = read(`(zone (net 0) (net_name "") (layer "F.SilkS")
        (polygon (pts ${BOX}))
        (filled_polygon (layer "F.SilkS") (pts ${BOX}) (pts ${HOLE})))`)
    const [area] = model.pcb.kicadBoard.drawings
    const size = area.points.reduce((sum, { x, y }, index, points) => {
        const next = points[(index + 1) % points.length]
        return sum + (x * next.y - next.x * y) / 2
    }, 0)

    assert.equal(Math.abs(size), 8 * 6 - 2 * 2)
})
