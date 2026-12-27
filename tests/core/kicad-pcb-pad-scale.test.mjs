// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadPcbParser } from '../../src/core/kicad/KicadPcbParser.mjs'

test('Footprint scale follows the axes of a pad, its slot and its copper layers', () => {
    const [pad] = KicadPcbParser.parse(`(kicad_pcb
        (footprint "Example:Slot" (layer "F.Cu")
            (transform (translate 15 20) (rotate 90) (scale 3 1))
            (pad "1" thru_hole rect (at 0 0) (size 4 2)
                (drill oval 1.2 0.6 (offset -0.3 0.2)) (layers "*.Cu" "*.Mask")
                (padstack (mode custom)
                    (layer "B.Cu" (shape circle) (size 3 3) (offset 0.1 0.2))))))`).pads

    assert.deepEqual([pad.width, pad.height], [4, 6])
    assert.deepEqual(
        [pad.drillWidth, pad.drillHeight, pad.drill],
        [1.2, 1.8, 1.2]
    )
    assert.deepEqual(pad.drillOffset, { x: -0.3, y: 0.6 })
    const [layer] = pad.padstack.layers
    assert.deepEqual(layer.size, { width: 6, height: 6 })
    assert.deepEqual(layer.offset, { x: 0.1, y: 0.6 })
})

test('Circular copper and round holes use the mean scale independently of the pad angle', () => {
    const [round, oblique] = KicadPcbParser.parse(`(kicad_pcb
        (footprint "Example:Pair" (layer "B.Cu")
            (transform (translate 10 5) (rotate -60) (scale 2 1))
            (pad "1" thru_hole circle (at 0 0 -60) (size 2 2)
                (drill 0.8 (offset 0.1 -0.1)) (layers "*.Cu" "*.Mask"))
            (pad "2" thru_hole oval (at 4 0 -30) (size 3 2)
                (drill 1) (layers "*.Cu" "*.Mask"))))`).pads

    assert.deepEqual([round.width, round.height], [3, 3])
    assert.deepEqual([round.drillWidth, round.drillHeight], [1.2, 1.2])
    assert.deepEqual(round.drillOffset, { x: 0.2, y: -0.1 })
    assert.deepEqual([oblique.width, oblique.height], [5.25, 2.5])
    assert.equal(oblique.drill, 1.5)
})
