// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonModelAdapter,
    KicadParser,
    PcbInteractionIndex,
    PcbScene3dBuilder,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const ANGLES = [0, 30, 90, 200, 330]
const LAYERS = ['F.SilkS', 'B.SilkS', 'F.Cu', 'B.Cu', 'In1.Cu']
const CASES = LAYERS.flatMap((layer) =>
    [false, true].flatMap((isMirrored) =>
        ANGLES.map((angle) => ({ layer, isMirrored, angle }))
    )
)

/**
 * Writes the effects of a text.
 * @param {boolean} isMirrored Whether the text is mirrored.
 * @returns {string}
 */
function effects(isMirrored) {
    return `(effects (font (size 1 1) (thickness 0.15))
        (justify left${isMirrored ? ' mirror' : ''}))`
}

/**
 * Reads a made-up board.
 * @param {string} nodes KiCad nodes.
 * @returns {object} Renderer model.
 */
function readBoard(nodes) {
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes))
    )
}

/**
 * Writes a part at 40, 30 with the given nodes.
 * @param {string} layer Layer of the texts, which tells the side of the part.
 * @param {number} turn Angle of the part.
 * @param {string} nodes Nodes of the part.
 * @returns {string}
 */
function part(layer, turn, nodes) {
    const side = layer.startsWith('B.') ? 'B' : 'F'
    return `(footprint "Made:Text" (layer "${side}.Cu") (at 40 30 ${turn})
        (property "Reference" "U1" (at 0 -9) (layer "${side}.Fab") (hide yes))
        ${nodes})`
}

/**
 * Returns where KiCad puts a point of an upright text beside its anchor. It
 * mirrors the text first and then turns it against the clock, on both sides.
 * @param {number[]} point Point right of and below the anchor.
 * @param {{ angle: number, isMirrored: boolean }} text Text.
 * @returns {number[]}
 */
function placed([x, y], { angle, isMirrored }) {
    const turn = (angle * Math.PI) / 180
    const read = isMirrored ? -x : x
    return [
        read * Math.cos(turn) + y * Math.sin(turn),
        -read * Math.sin(turn) + y * Math.cos(turn)
    ]
}

/**
 * Applies a drawn transform to points right of and below the anchor of a text.
 * @param {string} transform SVG transform.
 * @param {number[]} anchor Anchor of the text.
 * @param {number[]} point Point beside the anchor.
 * @returns {number[]} Point beside the anchor.
 */
function drawn(transform, anchor, point) {
    let [x, y] = [anchor[0] + point[0], anchor[1] + point[1]]
    const steps = [...transform.matchAll(/(\w+)\(([^)]*)\)/gu)].reverse()
    for (const [, name, list] of steps) {
        const values = list.split(' ').map(Number)
        if (name === 'translate') {
            ;[x, y] = [x + values[0], y + values[1]]
        } else if (name === 'scale') {
            ;[x, y] = [x * values[0], y * values[1]]
        } else {
            const [degrees, centerX = 0, centerY = 0] = values
            const turn = (degrees * Math.PI) / 180
            const [u, v] = [x - centerX, y - centerY]
            x = centerX + u * Math.cos(turn) - v * Math.sin(turn)
            y = centerY + u * Math.sin(turn) + v * Math.cos(turn)
        }
    }
    return [x - anchor[0], y - anchor[1]]
}

/**
 * Checks that a board shows its text `FR7` as KiCad does.
 * @param {object} board Renderer model.
 * @param {{ layer: string, angle: number, isMirrored: boolean }} text Expected text.
 * @param {string} name Name of the case.
 * @returns {void}
 */
function assertDrawn(board, text, name) {
    const side = text.layer.startsWith('B.') ? 'back' : 'front'
    const svg = PcbSvgRenderer.render(board, { side })
    const transform = svg.match(
        /aria-label="FR7"[^>]*transform="([^"]*)"/u
    )?.[1]
    assert.ok(transform, name)
    const { x, y } = PcbSvgRenderer.resolveBoardModel(board).texts.find(
        ({ value }) => value === 'FR7'
    )
    for (const point of [
        [3, 0],
        [0, 1]
    ]) {
        const [isX, isY] = drawn(transform, [x, y], point)
        const [wantX, wantY] = placed(point, text)
        assert.ok(Math.hypot(isX - wantX, isY - wantY) < 0.001, name)
    }
}

/**
 * Names one case.
 * @param {{ layer: string, angle: number, isMirrored: boolean }} text Text.
 * @returns {string}
 */
function nameOf({ layer, angle, isMirrored }) {
    return `${layer} ${isMirrored ? 'mirrored' : 'normal'} ${angle}`
}

test('texts of a board turn against the clock on both sides, mirrored or not', () => {
    for (const text of CASES) {
        const board = readBoard(`(gr_text "FR7" (at 40 30 ${text.angle})
            (layer "${text.layer}") ${effects(text.isMirrored)})`)
        assertDrawn(board, text, nameOf(text))
    }
})

test('texts of parts turn against the clock on both sides, mirrored or not', () => {
    for (const text of CASES) {
        for (const [turn, node, lock] of [
            [0, 'fp_text user', ' unlocked'],
            [75, 'fp_text user', ' unlocked'],
            [75, 'property "Value"', '']
        ]) {
            // Without the lock KiCad keeps texts of parts upright.
            const angle = lock || text.angle <= 90 ? text.angle : 30
            const nodes = `(${node} "FR7" (at 3 1 ${angle}${lock})
                (layer "${text.layer}") ${effects(text.isMirrored)})`
            assertDrawn(
                readBoard(part(text.layer, turn, nodes)),
                { ...text, angle },
                `${nameOf(text)} ${node} ${turn}`
            )
        }
    }
})

test('texts of dimensions turn alike', () => {
    for (const text of CASES) {
        const board =
            readBoard(`(dimension (type leader) (layer "${text.layer}")
            (pts (xy 20 20) (xy 28 23)) (height 0)
            (format (units 3) (units_format 0) (precision 4) (override_value "FR7"))
            (style (thickness 0.1) (arrow_length 1) (text_position_mode 2)
                (extension_offset 0.5))
            (gr_text "FR7" (at 40 30 ${text.angle}) (layer "${text.layer}")
                ${effects(text.isMirrored)}))`)
        assertDrawn(board, text, nameOf(text))
    }
})

test('text boxes turn alike, with their part', () => {
    const corners = '(pts (xy 0 0) (xy 8 0) (xy 8 3) (xy 0 3))'
    for (const text of CASES) {
        const box = `"FR7" ${corners} (angle ${text.angle})
            (layer "${text.layer}") ${effects(text.isMirrored)} (border no))`
        assertDrawn(readBoard(`(gr_text_box ${box}`), text, nameOf(text))
        assertDrawn(
            readBoard(part(text.layer, 75, `(fp_text_box ${box}`)),
            { ...text, angle: text.angle + 75 },
            `${nameOf(text)} in a turned part`
        )
    }
})

test('rows state the angles of all texts as their side is seen', () => {
    for (const text of CASES) {
        const { layer, angle } = text
        const board = readBoard(`
            (gr_text "FR7" (at 40 30 ${angle}) (layer "${layer}")
                ${effects(text.isMirrored)})
            (gr_text_box "BOX" (pts (xy 0 0) (xy 8 0) (xy 8 3) (xy 0 3))
                (angle ${angle}) (layer "${layer}") ${effects(text.isMirrored)})
            (dimension (type leader) (layer "${layer}")
                (pts (xy 20 20) (xy 28 23)) (height 0)
                (format (units 3) (override_value "DIM"))
                (gr_text "DIM" (at 60 30 ${angle}) (layer "${layer}")
                    ${effects(text.isMirrored)}))`)
        const isBottom = layer.startsWith('B.')
        for (const value of ['FR7', 'BOX', 'DIM']) {
            const row = CircuitJsonModelAdapter.fromRendererModel(board).find(
                (entry) => entry.text === value
            )
            assert.equal(
                row.ccw_rotation,
                (360 + (isBottom ? -angle : angle)) % 360,
                `${nameOf(text)} ${value}`
            )
        }
    }
})

test('texts are hit along the direction in which they are drawn', () => {
    for (const text of CASES) {
        const board =
            readBoard(`(gr_text "FR7FR7FR7FR7" (at 40 30 ${text.angle})
            (layer "${text.layer}") ${effects(text.isMirrored)})`)
        const side = text.layer.startsWith('B.') ? 'back' : 'front'
        const hits = (point) => {
            const [x, y] = placed(point, text)
            return PcbInteractionIndex.hitTest(
                board,
                { x: 40 + x, y: 30 + y },
                { side, tolerance: 0 }
            ).some((item) => item.type === 'text')
        }
        assert.equal(hits([1.5, 0]), true, nameOf(text))
        assert.equal(hits([0, 1.5]), false, nameOf(text))
    }
})

test('native scenes turn their texts alike', () => {
    for (const text of CASES.filter(({ layer }) => layer !== 'In1.Cu')) {
        const board = readBoard(`(gr_text "-" (at 40 30 ${text.angle})
            (layer "${text.layer}") ${effects(text.isMirrored)})`)
        const { detail } = PcbScene3dBuilder.build({
            pcb: { kicadBoard: PcbSvgRenderer.resolveBoardModel(board) }
        })
        // Scenes count `y` up.
        const [wantX, wantY] = placed([1, 0], text)
        if (text.layer.endsWith('.Cu')) {
            // Scenes turn a mirrored text the other way.
            const { rotation, mirrored } = detail.copperTexts[0]
            const sign = mirrored ? -1 : 1
            const turn = (sign * -rotation * Math.PI) / 180
            const isX = sign * Math.cos(turn)
            const isY = -sign * Math.sin(turn)
            assert.ok(
                Math.hypot(isX - wantX, isY - wantY) < 0.001,
                nameOf(text)
            )
            continue
        }

        const face = text.layer.startsWith('B.') ? 'bottom' : 'top'
        const [track] = detail.silkscreen[face].tracks
        const [x, y] = [track.x2 - track.x1, track.y1 - track.y2]
        const length = Math.hypot(x, y)
        assert.ok(
            Math.hypot(x / length - wantX, y / length - wantY) < 0.001,
            nameOf(text)
        )
    }
})
