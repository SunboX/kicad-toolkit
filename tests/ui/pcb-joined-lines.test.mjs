// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser, KicadPlainSvgRenderer } from '../../src/extensions.mjs'
import { PcbSvgJoinedLines } from '../../src/ui/PcbSvgJoinedLines.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

/**
 * Writes one track.
 * @param {number} place Number of its place in a row of tracks.
 * @param {{ layer?: string, net?: number, width?: number }} [options] Layer, net, and width.
 * @returns {string} KiCad node.
 */
function track(place, { layer = 'F.Cu', net = 1, width = 0.25 } = {}) {
    return `(segment (start ${10 + place} 20) (end ${11 + place} 20)
        (width ${width}) (layer "${layer}") (net ${net}))`
}

/**
 * Writes one line on the silkscreen.
 * @param {number} place Number of its place in a row of lines.
 * @param {string} [type] Line type.
 * @returns {string} KiCad node.
 */
function line(place, type = 'solid') {
    return `(gr_line (start ${10 + place} 30) (end ${11 + place} 30)
        (stroke (width 0.2) (type ${type})) (layer "F.SilkS"))`
}

/**
 * Parses a board with tracks and lines that differ in their net, layer, width,
 * and type.
 * @returns {object} Document model.
 */
function board() {
    const nodes = [
        '(net 0 "")',
        '(net 1 "A")',
        '(net 2 "B")',
        track(0),
        track(1),
        track(2, { width: 0.5 }),
        track(3, { net: 2 }),
        track(4, { net: 2 }),
        '(via (at 16 20) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 2))',
        track(6, { net: 2 }),
        track(7, { layer: 'B.Cu' }),
        track(8, { layer: 'B.Cu' }),
        line(0),
        line(1),
        line(2, 'dash'),
        line(3),
        `(gr_text "AXA" (at 20 40) (layer "F.SilkS")
            (effects (font (size 1 1) (thickness 0.15))))`
    ]
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes.join('\n')))
    )
}

/**
 * Lists the elements of a drawing. Joined lines count as one line each, and
 * lines have no key.
 * @param {string} markup SVG markup.
 * @returns {string[]}
 */
function elements(markup) {
    return markup.match(/<[^>]+>/gu).flatMap((element) => {
        if (element.startsWith('<line')) {
            return [element.replace(/ data-element-key="[^"]*"/u, '')]
        }
        const joined = element.match(
            /^<path (.*) d="(M\d[^"]*)" fill="none"\/>/u
        )
        if (!joined) return [element]
        return [...joined[2].matchAll(/M(\S+) (\S+?)L(\S+) ([^M]+)/gu)].map(
            ([, x1, y1, x2, y2]) =>
                `<line ${joined[1]} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`
        )
    })
}

test('neighboring lines of one look share an element', () => {
    const lines = new PcbSvgJoinedLines()
    const point = (x) => ({ x, y: 5 })
    lines.add('class="a"', point(0), point(1))
    lines.add('class="a"', point(1), point(2.5))
    lines.append('')
    lines.add('class="a"', point(4), point(5))
    lines.append('<circle/>')
    lines.add('class="a"', point(6), point(7))
    lines.add('class="b"', point(7), point(8))

    assert.equal(
        String(lines),
        '<path class="a" d="M0 5L1 5M1 5L2.5 5M4 5L5 5" fill="none"/>' +
            '<circle/>' +
            '<line class="a" x1="6" y1="5" x2="7" y2="5"/>' +
            '<line class="b" x1="7" y1="5" x2="8" y2="5"/>'
    )
    assert.equal(String(new PcbSvgJoinedLines()), '')
})

test('a joined element stays small', () => {
    const lines = new PcbSvgJoinedLines()
    for (let x = 0; x < 40; x += 1) {
        lines.add('class="a"', { x, y: 5 }, { x: x + 1, y: 5 })
    }

    assert.deepEqual(
        [...String(lines).matchAll(/ d="([^"]*)"/gu)].map(
            ([, ways]) => ways.split('M').length - 1
        ),
        [16, 16, 8]
    )
})

test('boards with joined tracks show the same in the same order', () => {
    const model = board()
    // Three groups of tracks on both sides, and lines on the front only.
    for (const [side, joinedPaths] of [
        ['front', 4],
        ['back', 3]
    ]) {
        const view = { side, includeOppositeCopper: true }
        const usual = KicadPlainSvgRenderer.renderPcb(model, view)
        const joined = KicadPlainSvgRenderer.renderPcb(model, {
            ...view,
            joinTracks: true
        })

        assert.match(usual, /<line [^>]* data-element-key="/u)
        assert.equal(joined.match(/<path [^>]* d="M\d/gu).length, joinedPaths)
        assert.deepEqual(elements(joined), elements(usual))
        for (const joinTracks of [undefined, null, false]) {
            assert.equal(
                KicadPlainSvgRenderer.renderPcb(model, { ...view, joinTracks }),
                usual
            )
        }
    }
})

test('the letters of a text line are one shape', () => {
    const markup = KicadPlainSvgRenderer.renderPcb(board(), { side: 'front' })
    const [, d] = markup.match(/<path class="pcb-label-stroke" d="([^"]*)"\/>/u)

    assert.equal(markup.match(/pcb-label-line/gu).length, 1)
    assert.equal(markup.match(/pcb-label-stroke/gu).length, 1)
    assert.ok(d.split('M').length > 5)
})
