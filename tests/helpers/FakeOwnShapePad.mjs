// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadParser, PcbInteractionIndex } from '../../src/extensions.mjs'
import { FakeKicadBoard } from './FakeKicadBoard.mjs'

/**
 * Makes boards with one pad that has a form of its own.
 */
export class FakeOwnShapePad {
    /**
     * Reads a made-up board. Its part lies at 40, 30.
     * @param {string} shapes Shapes of the pad.
     * @param {{ side?: 'F' | 'B', turn?: number, angle?: number, size?: string, anchor?: string, x?: number, y?: number }} [options] Side and angle of the part, and angle, size, anchor, and place of the pad.
     * @returns {object}
     */
    static read(shapes, options = {}) {
        const { side = 'F', turn = 0, angle = 0, x = 0, y = 0 } = options
        const { size = '0.4 0.4', anchor = 'rect' } = options
        const text = FakeKicadBoard.withNodes(`
            (footprint "Made:Own" (layer "${side}.Cu") (at 40 30 ${turn})
                (property "Reference" "U1" (at 0 -9) (layer "${side}.SilkS"))
                (pad "1" smd custom (at ${x} ${y} ${angle}) (size ${size})
                    (layers "${side}.Cu" "${side}.Mask") (net 1 "A")
                    (options (clearance outline)${anchor && ` (anchor ${anchor})`})
                    (primitives ${shapes})))`)
        return KicadParser.parseArrayBuffer(
            'made.kicad_pcb',
            FakeKicadBoard.bytes(text)
        )
    }

    /**
     * Tells which of the given places a click on the pad meets.
     * @param {object} board Board.
     * @param {[number, number][]} places Places, counted from the part.
     * @param {'front' | 'back'} [side] Side that is seen.
     * @returns {boolean[]}
     */
    static hits(board, places, side = 'front') {
        return places.map(([x, y]) =>
            PcbInteractionIndex.hitTest(
                board,
                { x: 40 + x, y: 30 + y },
                { side }
            ).some(({ type }) => type === 'pad')
        )
    }
}
