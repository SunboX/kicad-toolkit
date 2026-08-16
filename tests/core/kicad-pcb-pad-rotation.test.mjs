// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadPcbParser } from '../../src/core/kicad/KicadPcbParser.mjs'

test('KicadPcbParser preserves board-oriented pad rotations in rotated front footprints', () => {
    const board = KicadPcbParser.parse(rotatedFrontPadFixture(), {
        fileName: 'rotated-front-pad-fake.kicad_pcb'
    })

    assert.deepEqual(
        board.pads.map((pad) => pad.rotation),
        [270, 270]
    )
})

/**
 * Builds a source-neutral KiCad fixture whose pad apertures use board angles.
 * @returns {string}
 */
function rotatedFrontPadFixture() {
    return `(kicad_pcb
        (version 20240108)
        (generator "kicad-toolkit-test")
        (general (thickness 1.6))
        (layers
            (0 "F.Cu" signal)
            (31 "B.Cu" signal)
            (37 "F.SilkS" user "f.silkscreen")
            (44 "Edge.Cuts" user)
        )
        (footprint "Fake:Rotated_Pair"
            (layer "F.Cu")
            (at 10 20 -90)
            (property "Reference" "X1"
                (at 0 -2 270)
                (layer "F.SilkS")
                (effects (font (size 1 1) (thickness 0.15)))
            )
            (pad "1" smd roundrect
                (at -1 0 270)
                (size 0.6 1.4)
                (layers "F.Cu" "F.Paste" "F.Mask")
                (roundrect_rratio 0.25)
            )
            (pad "2" smd roundrect
                (at 1 0 270)
                (size 0.6 1.4)
                (layers "F.Cu" "F.Paste" "F.Mask")
                (roundrect_rratio 0.25)
            )
        )
    )`
}
