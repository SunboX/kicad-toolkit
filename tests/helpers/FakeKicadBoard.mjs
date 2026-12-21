// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionParser, SExpressionTree } from '../../src/legacy-parser.mjs'

const { child, children } = SExpressionTree

/**
 * Writes made-up KiCad boards and reads the drawn places of any KiCad board.
 *
 * The reader turns pads the way KiCad does and shares no code with the
 * exporter, so a mirrored or wrongly turned board cannot pass unnoticed.
 */
export class FakeKicadBoard {
    /**
     * Writes a board with one uneven part.
     * @param {{ side?: 'F' | 'B', turn?: number, x?: number, y?: number, parts?: string, drawings?: string }} [options] Side, angle, and place of the part, further nodes of the part and of the board.
     * @returns {string}
     */
    static withPart(options = {}) {
        const { side = 'F', turn = 0, x = 40, y = 30 } = options
        const mirror = side === 'B' ? ' mirror' : ''
        const face = `"${side}.Cu" "${side}.Mask" "${side}.Paste"`
        return FakeKicadBoard.withNodes(`
            (footprint "Made:Part" (layer "${side}.Cu") (at ${x} ${y} ${turn})
                (property "Reference" "U1" (at 0 -4 ${turn}) (layer "${side}.SilkS")
                    (effects (font (size 1.2 0.8) (thickness 0.15)) (justify left${mirror})))
                (property "Value" "MADE" (at 1 4 ${turn}) (layer "${side}.Fab")
                    (effects (font (size 1 1) (thickness 0.15))${mirror ? ' (justify mirror)' : ''}))
                (fp_line (start -2 -1) (end 2 -1.4) (stroke (width 0.12) (type solid)) (layer "${side}.SilkS"))
                (pad "1" smd rect (at -3 0.5 ${turn}) (size 1.6 0.6) (layers ${face}) (net 1 "A"))
                (pad "2" smd roundrect (at 3 -0.25 ${turn + 20}) (size 1.4 0.4) (layers ${face}) (roundrect_rratio 0.25) (net 2 "B"))
                (pad "3" thru_hole oval (at -3 3 ${turn}) (size 1.2 2.2) (drill oval 0.6 1.4) (layers "*.Cu" "*.Mask"))
                (pad "4" thru_hole rect (at 3 3 ${turn}) (size 2 1.2) (drill 0.6 (offset 0.4 0.1)) (layers "*.Cu" "*.Mask"))
                (pad "5" smd custom (at 5 -2 ${turn + 90}) (size 0.3 0.3) (layers ${face})
                    (options (clearance outline) (anchor circle))
                    (primitives (gr_poly (pts (xy -0.6 -0.3) (xy 0.9 -0.3) (xy 0.2 0.5)) (width 0) (fill yes))))
                (pad "" smd rect (at -5 -2 ${turn}) (size 0.5 0.3) (layers "${side}.Paste"))
                (pad "" smd rect (at -5 -3 ${turn}) (size 0.5 0.9) (layers ${face}))
                (pad "" np_thru_hole circle (at -5 3 ${turn}) (size 1 1) (drill 1) (layers "*.Cu" "*.Mask"))
                ${options.parts || ''}
            )
            (gr_line (start 5 92) (end 60 95) (stroke (width 0.2) (type solid)) (layer "F.SilkS"))
            (segment (start 12 15.5) (end 20 8) (width 0.3) (layer "F.Cu") (net 1))
            (via (at 20 8) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 1))
            ${options.drawings || ''}`)
    }

    /**
     * Writes a board that holds the given nodes.
     * @param {string} nodes KiCad nodes.
     * @returns {string}
     */
    static withNodes(nodes) {
        return `(kicad_pcb (version 20240108) (generator "made")
            (general (thickness 1.6))
            (layers (0 "F.Cu" signal) (31 "B.Cu" signal)
                (34 "B.Paste" user) (35 "F.Paste" user)
                (36 "B.SilkS" user) (37 "F.SilkS" user)
                (38 "B.Mask" user) (39 "F.Mask" user) (44 "Edge.Cuts" user)
                (46 "B.CrtYd" user) (47 "F.CrtYd" user)
                (48 "B.Fab" user) (49 "F.Fab" user))
            (net 0 "") (net 1 "A") (net 2 "B")
            (gr_poly (pts (xy 0 0) (xy 90 0) (xy 90 70) (xy 70 100) (xy 0 100))
                (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
            ${nodes})`
    }

    /**
     * Returns the bytes of a text file.
     * @param {string} text File content.
     * @returns {ArrayBuffer}
     */
    static bytes(text) {
        return new TextEncoder().encode(text).buffer
    }

    /**
     * Reads what the parts of a board show, in places of the board.
     * @param {string} text KiCad board.
     * @returns {{ reference: string, side: string, at: number[], pads: object[] }[]}
     */
    static parts(text) {
        return children(SExpressionParser.parse(text), 'footprint').map(
            (footprint) => {
                const [x, y, turn = 0] = FakeKicadBoard.numbers(
                    child(footprint, 'at')
                )
                return {
                    reference: String(
                        children(footprint, 'property').find(
                            (node) => node[1] === 'Reference'
                        )?.[2]
                    ),
                    side: String(child(footprint, 'layer')?.[1]),
                    at: [x, y, FakeKicadBoard.#turn(turn, 360)],
                    pads: children(footprint, 'pad')
                        .map((pad) => FakeKicadBoard.#pad(pad, { x, y, turn }))
                        .sort((a, b) =>
                            JSON.stringify(a).localeCompare(JSON.stringify(b))
                        )
                }
            }
        )
    }

    /**
     * Returns the numbers of a node.
     * @param {Array | undefined} node KiCad node.
     * @returns {number[]}
     */
    static numbers(node) {
        return (node || []).slice(1).map(Number).filter(Number.isFinite)
    }

    /**
     * Reads one pad in places of the board.
     * @param {Array} pad Pad node.
     * @param {{ x: number, y: number, turn: number }} part Place of the part.
     * @returns {object}
     */
    static #pad(pad, part) {
        const [x, y, angle = 0] = FakeKicadBoard.numbers(child(pad, 'at'))
        const place = FakeKicadBoard.#moved([x, y], part.turn, part)
        const drill = child(pad, 'drill')
        const offset = FakeKicadBoard.numbers(child(drill, 'offset'))
        const copper = FakeKicadBoard.#moved(
            offset.length ? offset : [0, 0],
            angle,
            { x: place[0], y: place[1] }
        )
        const outline = children(child(pad, 'primitives'), 'gr_poly').flatMap(
            (polygon) =>
                children(child(polygon, 'pts'), 'xy').map((point) =>
                    FakeKicadBoard.#moved(
                        FakeKicadBoard.numbers(point),
                        angle,
                        { x: copper[0], y: copper[1] }
                    )
                )
        )
        const shape = String(pad[3])
        // A shape turned by a quarter is the same as one with changed sides.
        const halfTurn = FakeKicadBoard.#turn(angle, 180)
        const upright = (sides) => (halfTurn < 90 ? sides : sides.toReversed())
        const slot = FakeKicadBoard.numbers(drill)
        return {
            number: String(pad[1]),
            type: String(pad[2]),
            shape,
            copper: outline.length ? outline : copper,
            ...(drill ? { hole: place, drill: upright(slot) } : {}),
            ...(outline.length
                ? {}
                : {
                      size: upright(FakeKicadBoard.numbers(child(pad, 'size'))),
                      angle:
                          shape === 'circle'
                              ? 0
                              : FakeKicadBoard.#turn(angle, 90)
                  }),
            layers: child(pad, 'layers').slice(1).map(String).sort(),
            net: String(child(pad, 'net')?.[2] || '')
        }
    }

    /**
     * Turns a distance counter-clockwise as seen on the screen and moves it.
     * @param {number[]} distance Distance from the origin.
     * @param {number} angle Angle in degrees.
     * @param {{ x: number, y: number }} origin Place of the origin.
     * @returns {number[]}
     */
    static #moved([x, y], angle, origin) {
        const radians = (angle * Math.PI) / 180
        return [
            origin.x + x * Math.cos(radians) + y * Math.sin(radians),
            origin.y - x * Math.sin(radians) + y * Math.cos(radians)
        ].map((value) => Math.round(value * 1000) / 1000 + 0)
    }

    /**
     * Returns an angle within one turn.
     * @param {number} angle Angle in degrees.
     * @param {number} full Degrees after which the shape repeats.
     * @returns {number}
     */
    static #turn(angle, full) {
        const turned = ((angle % full) + full) % full
        return Math.round(turned * 1000) / 1000
    }
}
