// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { Parser } from '../src/parser.mjs'
import { PcbScene3dBuilder } from '../src/scene3d.mjs'

/**
 * Reads one small board with an optional physical stackup.
 * @param {string} [stackup] Stackup declaration.
 * @param {string} [extensions] Extension policy.
 * @returns {object} Canonical document and board row.
 */
function readBoard(stackup = '', extensions = 'none') {
    const data = `(kicad_pcb (version 20241229)
        (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
        (setup ${stackup})
        (gr_rect (start 0 0) (end 10 5) (layer "Edge.Cuts")))`
    const document = Parser.parse(
        { fileName: 'board.kicad_pcb', data },
        { extensions }
    )
    for (const board of document.model) {
        if (board.type === 'pcb_board') return { board, document }
    }
    assert.fail('Expected a PCB board row')
}

/** Checks front-mask priority in the canonical scene without native data. */
function frontMask() {
    const { board, document } = readBoard(`(stackup
        (layer "B.Mask" (type "Bottom Solder Mask") (color "Red"))
        (layer "F.Mask" (type "Top Solder Mask") (color "Black")))`)
    const scene = PcbScene3dBuilder.build(document)
    assert.equal(board.solder_mask_color, '#242424')
    assert.equal(scene.board.solderMaskColor, '#242424')
    assert.ok(
        scene.materials.some(
            /** Finds the material used by the board. */
            (row) => row.id === 'board-core' && row.color === '#242424'
        )
    )
}

/** Checks the back fallback and retention of both original layer values. */
function backMask() {
    const { board, document } = readBoard(
        `(stackup
            (layer "F.Mask" (color "Not specified"))
            (layer "B.Mask" (color "Light Blue 1")))`,
        'full'
    )
    assert.equal(board.solder_mask_color, '#364F74')
    const { layers } =
        document.extensions.kicad.native.pcb.kicadBoard.setup.stackup
    assert.equal(layers[0].color, 'Not specified')
    assert.equal(layers[1].color, 'Light Blue 1')
}

/** Verifies the alpha channel never shifts the RGB channels. */
function customMask() {
    for (const [source, expected] of [
        ['#0033af', '#0033AF'],
        ['#Ff1e00AA', '#FF1E00'],
        ['#00000000', '#000000']
    ]) {
        const { board } = readBoard(
            `(stackup (layer "B.Mask" (color "${source}")))`
        )
        assert.equal(board.solder_mask_color, expected)
    }
}

/** Ensures absent or unknown colors leave the renderer's default intact. */
function omittedMask() {
    for (const stackup of [
        '',
        '(stackup (layer "F.SilkS" (color "Blue")))',
        '(stackup (layer "F.Mask" (color "#0000000")) (layer "B.Mask" (color "unknown")))'
    ]) {
        const { board } = readBoard(stackup)
        assert.equal(Object.hasOwn(board, 'solder_mask_color'), false)
    }
}

test(
    'the front mask sets the shared color regardless of stack order',
    frontMask
)
test('an unknown front color falls back to a named back mask', backMask)
test('custom RGB and RGBA preserve all three channels', customMask)
test('absent and invalid mask colors leave the board color unset', omittedMask)
