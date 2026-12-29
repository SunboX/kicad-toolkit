// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadFootprintLibraryParser } from '../../src/core/kicad/KicadFootprintLibraryParser.mjs'
import { KicadPcbParser } from '../../src/core/kicad/KicadPcbParser.mjs'
import { SExpressionParser } from '../../src/core/kicad/SExpressionParser.mjs'

/**
 * Writes the teardrop settings of a pad.
 * @param {string} ratio Text of the filter ratio.
 * @returns {string}
 */
function teardrops(ratio) {
    return `(teardrops
        (best_length_ratio 0.5) (max_length 1) (best_width_ratio 1)
        (max_width 2) (curved_edges no)${ratio}
        (enabled yes) (allow_two_segments yes) (prefer_zone_connections yes))`
}

/**
 * Writes a footprint of two pads with teardrop settings.
 * @param {string} name Name of the footprint.
 * @param {string} ratio Text of the filter ratio.
 * @returns {string}
 */
function footprint(name, ratio) {
    const pad = (number, x) =>
        `(pad "${number}" smd rect (at ${x} 0) (size 1 1) (layers "F.Cu")
            ${teardrops(ratio)})`
    return `(footprint "${name}" (layer "F.Cu") (at 10 10)
        (property "Reference" "R1" (at 0 -2) (layer "F.SilkS"))
        ${pad(1, -1)} ${pad(2, 1)})`
}

/**
 * Takes the content of a model without its classes.
 * @param {object} model Parsed model.
 * @returns {object}
 */
function plain(model) {
    return JSON.parse(JSON.stringify(model))
}

test('A setting without its opening parenthesis ends at its own closing one', () => {
    for (const ratio of [
        'filter_ratio 0.9)',
        ' filter_ratio 0.9 )',
        '\n\tfilter_ratio\n\t0.9)'
    ]) {
        assert.deepEqual(
            SExpressionParser.parse(`(pad ${teardrops(ratio)} (net 1))`),
            SExpressionParser.parse(
                `(pad ${teardrops('(filter_ratio 0.9)')} (net 1))`
            )
        )
    }
})

test('Names without a value stay names in lists of settings', () => {
    assert.deepEqual(
        SExpressionParser.parse(
            '(pad (teardrops enabled (max_length 1) allow_two_segments) (net 1))'
        ),
        [
            'pad',
            ['teardrops', 'enabled', ['max_length', 1], 'allow_two_segments'],
            ['net', 1]
        ]
    )
})

test('Names with a value stay in their list everywhere else', () => {
    assert.deepEqual(
        SExpressionParser.parse(
            '(root (at 1 2 unlocked) (font bold italic 1))'
        ),
        ['root', ['at', 1, 2, 'unlocked'], ['font', 'bold', 'italic', 1]]
    )
    assert.throws(
        () => SExpressionParser.parse('(root (size 1 1) width 2))'),
        /Unexpected closing parenthesis/
    )
})

test('Boards and footprint files with such settings read like complete ones', () => {
    const board = (ratio) =>
        KicadPcbParser.parse(`(kicad_pcb (version 20241229)
            (layers (0 "F.Cu" signal) (2 "B.Cu" signal))
            ${footprint('Fake:R_Fake', ratio)}
            (segment (start 0 0) (end 5 0) (width 0.2) (layer "F.Cu")))`)
    const bare = board('filter_ratio 0.9)')

    assert.deepEqual(bare.pads[0].teardrops, {
        enabled: true,
        allowTwoSegments: true,
        preferZoneConnections: false,
        bestLengthRatio: 0.5,
        maxLength: 1,
        bestWidthRatio: 1,
        maxWidth: 2,
        curvedEdges: false,
        filterRatio: 0.9
    })
    assert.equal(bare.pads.length, 2)
    assert.deepEqual(plain(bare), plain(board('(filter_ratio 0.9)')))

    const library = (ratio) =>
        KicadFootprintLibraryParser.parse(footprint('R_Fake', ratio))
    const part = library('filter_ratio 0.9)')
    assert.equal(part.pcbLibrary.footprints[0].pads.length, 2)
    assert.deepEqual(
        plain(part.pcbLibrary),
        plain(library('(filter_ratio 0.9)').pcbLibrary)
    )
})
