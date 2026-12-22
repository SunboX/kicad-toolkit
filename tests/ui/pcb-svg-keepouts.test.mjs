// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    KicadPcbParser,
    PcbInteractionIndex,
    PcbInteractionLayerModel,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const BOX = '(xy 10 20) (xy 16 20) (xy 16 24) (xy 10 24)'
const BOX_PATH = 'M 10 20 L 16 20 L 16 24 L 10 24 Z'

/**
 * Writes one made-up rule area.
 * @param {{ layers?: string, targets?: string, outlines?: string[], name?: string }} [options] Nodes of the area.
 * @returns {string}
 */
function area(options = {}) {
    const {
        layers = '(layer "F.Cu")',
        targets = '(tracks not_allowed) (vias not_allowed) (pads allowed) (copperpour allowed) (footprints allowed)',
        outlines = [BOX],
        name = ''
    } = options
    return `(zone (net 0) (net_name "") ${layers} ${name ? `(name "${name}")` : ''}
        (hatch edge 0.5) (keepout ${targets})
        ${outlines.map((points) => `(polygon (pts ${points}))`).join('')})`
}

/**
 * Reads a made-up board with one inner layer.
 * @param {string} nodes KiCad nodes.
 * @returns {object}
 */
function boardOf(nodes) {
    return KicadPcbParser.parse(
        FakeKicadBoard.withNodes(nodes).replace(
            '(31 "B.Cu" signal)',
            '(1 "In1.Cu" signal) (31 "B.Cu" signal)'
        ),
        { fileName: 'made.kicad_pcb' }
    )
}

/**
 * Lists the drawn keepouts with their attributes.
 * @param {string} svg SVG markup.
 * @returns {Record<string, string>[]}
 */
function keepoutsOf(svg) {
    return [...svg.matchAll(/<path (class="pcb-keepout[^>]*)\/>/gu)].map(
        ([, attributes]) =>
            Object.fromEntries(
                [...attributes.matchAll(/([\w-]+)="([^"]*)"/gu)].map(
                    ([, name, value]) => [name, value]
                )
            )
    )
}

/**
 * Renders the keepouts of a made-up board.
 * @param {string} nodes KiCad nodes.
 * @param {object} [options] Render options.
 * @returns {Record<string, string>[]}
 */
function drawn(nodes, options) {
    return keepoutsOf(PcbSvgRenderer.render(boardOf(nodes), options))
}

test('a keepout is drawn once with its outline, layers, and what it forbids', () => {
    const [keepout, ...others] = drawn(
        area({ layers: '(layers "B.Cu" "F.Cu")', name: 'Made & <marked>' })
    )

    assert.equal(others.length, 0)
    assert.equal(keepout.class, 'pcb-keepout')
    assert.equal(keepout.d, BOX_PATH)
    assert.equal(keepout['data-keepout-layers'], 'F.Cu B.Cu')
    assert.equal(keepout['data-keepout-forbids'], 'tracks vias')
    assert.equal(keepout['data-keepout-name'], 'Made &amp; &lt;marked&gt;')
})

test('keepouts of footprints stand at their places of the board', () => {
    const [keepout] = drawn(`(footprint "Made:Part" (layer "F.Cu")
        (at 40 30 90) (property "Reference" "U1" (at 0 0)) ${area()})`)

    assert.equal(keepout.d, BOX_PATH)
})

test('arcs of an outline are followed and further outlines are holes', () => {
    const [keepout] = drawn(
        area({
            outlines: [
                '(arc (start 10 24) (mid 13 18) (end 16 24)) (xy 16 28) (xy 10 28)',
                '(xy 12 25) (xy 14 25) (xy 14 27) (xy 12 27)'
            ]
        })
    )
    const [outline, hole, ...more] = keepout.d.split(/(?<=Z) /u)

    assert.ok(outline.split(' L ').length > 8)
    assert.equal(hole, 'M 12 25 L 14 25 L 14 27 L 12 27 Z')
    assert.equal(more.length, 0)
    assert.equal(keepout['fill-rule'], 'evenodd')
})

test('each side shows its keepouts and those of the other side on request', () => {
    const nodes = [
        area({ name: 'front' }),
        area({ name: 'back', layers: '(layer "B.Cu")' }),
        area({ name: 'both', layers: '(layers "F&B.Cu")' }),
        area({ name: 'inner', layers: '(layer "In1.Cu")' }),
        area({ name: 'all', layers: '(layers "*.Cu")' })
    ].join('')
    const names = (options) =>
        drawn(nodes, options).map(
            (keepout) =>
                keepout['data-keepout-name'] +
                (keepout.class.includes('--opposite') ? ' (opposite)' : '')
        )

    assert.deepEqual(names({ side: 'front' }), [
        'front',
        'both',
        'inner',
        'all'
    ])
    assert.deepEqual(names({ side: 'back' }), ['back', 'both', 'inner', 'all'])
    assert.deepEqual(names({ side: 'front', includeOppositeCopper: true }), [
        'back (opposite)',
        'front',
        'both',
        'inner',
        'all'
    ])
    assert.equal(
        drawn(area({ layers: '(layers "*.Cu")' }))[0]['data-keepout-layers'],
        'F.Cu In1.Cu B.Cu'
    )
    // The board has no such layer.
    assert.deepEqual(drawn(area({ layers: '(layer "In2.Cu")' })), [])
})

test('rule areas that forbid nothing or cover no copper are not drawn', () => {
    const allowed =
        '(tracks allowed) (vias allowed) (pads allowed) (copperpour allowed) (footprints allowed)'

    assert.deepEqual(
        drawn(
            area({ targets: allowed }) +
                area({ layers: '(layer "F.SilkS")' }) +
                area({ outlines: ['(xy 1 1) (xy 2 2)'] }) +
                `(zone (net 1) (net_name "A") (layer "F.Cu") (polygon (pts ${BOX})))`
        ),
        []
    )
})

test('keepouts lie above the copper and below pads', () => {
    const svg = PcbSvgRenderer.render(
        KicadPcbParser.parse(
            FakeKicadBoard.withPart({
                drawings:
                    area() +
                    `(zone (net 1) (net_name "A") (layer "F.Cu") (filled_polygon (layer "F.Cu") (pts ${BOX})))`
            })
        )
    )
    const at = (name) => svg.indexOf(`class="${name}"`)

    assert.ok(at('pcb-zone') > 0 && at('pcb-zone') < at('pcb-keepout'))
    assert.ok(at('pcb-segment') < at('pcb-keepout'))
    assert.ok(at('pcb-keepout') < at('pcb-pad'))
})

test('keepouts are no copper, belong to no net, and cannot be selected', () => {
    const board = boardOf(area({ layers: '(layers "F.Cu" "B.Cu")' }))
    const [keepout] = keepoutsOf(PcbSvgRenderer.render(board))

    assert.equal(keepout['pointer-events'], 'none')
    for (const name of [
        'data-material',
        'data-net',
        'data-layer',
        'data-component',
        'data-component-key'
    ]) {
        assert.equal(name in keepout, false, name)
    }
    assert.deepEqual(PcbInteractionIndex.hitTest(board, { x: 12, y: 22 }), [])
})

test('keepouts are among the virtual layers, with the layers they cover', () => {
    const board = boardOf(area({ layers: '(layers "F.Cu" "B.Cu")' }))
    const { virtualLayers } = PcbInteractionLayerModel.resolve(board)

    assert.deepEqual(
        virtualLayers.find((layer) => layer.key === 'keepouts'),
        {
            key: 'keepouts',
            label: 'Keepouts',
            physicalLayerKeys: ['F.Cu', 'B.Cu']
        }
    )
})

test('exports of single layers hold the keepouts of the layer', () => {
    const counts = Object.fromEntries(
        PcbSvgRenderer.renderLayerSvgs(
            boardOf(area() + area({ layers: '(layers "F.Cu" "B.Cu")' }))
        ).map(({ layerKey, svg }) => [layerKey, keepoutsOf(svg).length])
    )

    assert.deepEqual(counts, {
        'F.Cu': 2,
        'In1.Cu': 0,
        'B.Cu': 1,
        'B.SilkS': 0,
        'F.SilkS': 0,
        'B.Mask': 0,
        'F.Mask': 0
    })
})
