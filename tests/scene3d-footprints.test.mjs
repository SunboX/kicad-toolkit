// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadParser,
    PcbScene3dBuilder,
    PcbScene3dScenePreparator
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'

const MM_PER_MIL = 0.0254
const fileName = 'layout.kicad_pcb'

/** One through-hole header anchored on its first pin, plus a rotated chip. */
function sample() {
    return new TextEncoder().encode(`(kicad_pcb (version 20241229)
        (general (thickness 0.8))
        (gr_rect (start 0 0) (end 30 24) (layer "Edge.Cuts"))
        (footprint "Hole" (layer "F.Cu") (at 4 5)
            (property "Reference" "H1")
            (pad "" np_thru_hole circle (at 0 0) (size 2 2) (drill 2) (layers "*.Cu")))
        (footprint "Pins:PinHeader_1x03_P2.54mm_Vertical" (layer "F.Cu") (at 7 6)
            (property "Reference" "J1")
            (fp_rect (start -1.27 -1.27) (end 1.27 6.35) (layer "F.Fab"))
            (fp_rect (start -2 -1) (end 3 12) (layer "B.Fab"))
            (pad "1" thru_hole rect (at 0 0) (size 1.5 1.5) (drill 1) (layers "*.Cu"))
            (pad "2" thru_hole circle (at 0 2.54) (size 1.5 1.5) (drill 1) (layers "*.Cu"))
            (pad "3" thru_hole circle (at 0 5.08) (size 1.5 1.5) (drill 1) (layers "*.Cu"))
            (model "pins.step" (offset (xyz 0 0 0))))
        (footprint "R_0603" (layer "B.Cu") (at 14 8 90)
            (property "Reference" "R1")
            (fp_rect (start -1 -0.5) (end 1 0.5) (layer "B.Fab"))
            (pad "1" smd rect (at -1 0) (size 1 1) (layers "B.Cu"))
            (pad "2" smd rect (at 1 0) (size 1 1) (layers "B.Cu")))
        (footprint "R_0603" (layer "F.Cu") (at 18 5)
            (property "Reference" "R1")
            (property "Value" "dnf")
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))
            (model "pins.step"))
        (footprint "LED" (layer "F.Cu") (at 10 5)
            (property "Reference" "D1")
            (attr smd dnp)
            (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))
            (model "pins.step"))
        (footprint "Mark" (layer "F.Cu") (at 10 3)
            (property "Reference" "M1")))`).buffer
}

/**
 * Checks the converted measurement at native precision.
 * @param {number} value Mil.
 * @param {number} expected Millimeters.
 */
function near(value, expected) {
    assert.ok(
        Math.abs(value * MM_PER_MIL - expected) < 1e-6,
        `${value} mil, expected ${expected} mm`
    )
}

test('Body centers, terminals and mounted faces use one frame after a hole is omitted', async () => {
    const doc = KicadParser.parseArrayBuffer(fileName, sample())
    const scene = await PcbScene3dScenePreparator.prepare(doc)
    near(scene.board.thicknessMil, 0.8)
    const [header, chip, omitted, dnp, mark] = scene.components
    assert.deepEqual(
        scene.components.map((p) => p.componentIndex),
        [1, 2, 3, 4, 5]
    )
    const pins = scene.detail.pads.filter(
        (pad) => pad.componentIndex === header.componentIndex
    )
    assert.equal(pins.length, 3)
    near(header.boardPositionMil.y, 24 - 8.54)
    near(header.positionMil.y, 12 - 8.54)
    near(header.boardPositionMil.y - pins[1].y, 0)
    near(header.body.sizeMil.depth, 7.62)
    assert.deepEqual(header.body.footprintModel, {
        style: 'pin-header',
        pinCount: 3,
        rowCount: 1,
        pinPitchMil: 100
    })
    near(header.positionMil.z, (0.8 + 2.54 * 0.45) / 2)
    assert.equal(chip.body.footprintModel.style, 'passive-chip')
    near(chip.body.sizeMil.width, 2)
    near(chip.body.sizeMil.depth, 1)
    near(chip.positionMil.z + chip.body.sizeMil.height / 2, -0.4)
    assert.notEqual(chip.renderFallbackBody, false)
    for (const owner of [omitted, dnp, mark])
        assert.equal(owner.renderFallbackBody, false)
    assert.equal(omitted.doNotPopulate, true)
    assert.equal(dnp.doNotPopulate, true)
})

test('Model placement keeps its original anchor, omitted footprints never request a model', () => {
    const doc = KicadParser.parseArrayBuffer(fileName, sample())
    const scene = PcbScene3dBuilder.build(doc, {
        boardThicknessMil: 50,
        sessionAssets: [
            { name: 'pins.step', relativePath: 'pins.step', format: 'step' }
        ]
    })
    assert.deepEqual(
        scene.externalPlacements.map((p) => p.componentIndex),
        [1]
    )
    const [placed] = scene.externalPlacements
    near(placed.positionMil.y, 6)
    assert.equal(placed.positionMil.z, 25)
    assert.equal(scene.externalModels.length, 1)
    assert.equal(
        doc.pcb.components[1].y,
        scene.board.centerY - placed.positionMil.y
    )
    assert.equal(
        scene.components[1].boardPositionMil.y,
        scene.board.centerY + scene.components[1].positionMil.y
    )
})

test('Canonical PCB rows retain the same measured package, independent anchor and population instructions', () => {
    const { model } = Parser.parse({ fileName, data: sample() })
    const parts = model.filter((row) => row.type === 'pcb_component')
    const sources = model.filter((row) => row.type === 'source_component')
    const header = parts[1]
    assert.equal(header.center.y, 6)
    assert.ok(Math.abs(header.fabrication_body.center.y - 8.54) < 1e-6)
    assert.deepEqual(header.fabrication_body.pin_grid, {
        rows: 1,
        count: 3,
        pitch: 2.54
    })
    assert.equal(parts[2].fabrication_body.passive_chip, true)
    assert.equal(sources[2].do_not_populate, undefined)
    assert.equal(sources[3].do_not_populate, true)
    assert.equal(sources[4].do_not_populate, true)
    assert.equal(parts[5].fabrication_body, undefined)
})

test('Coincident footprints on opposite faces keep independent keys in models and shifted bodies', () => {
    const parts = ['F', 'B'].map(
        (side) => `(footprint "R_0603" (layer "${side}.Cu") (at 7 6)
        (property "Reference" "Q1")
        (fp_rect (start 0 -0.5) (end 2 0.5) (layer "${side}.Fab"))
        (pad "1" smd rect (at 0 0) (size 1 1) (layers "${side}.Cu"))
        (pad "2" smd rect (at 2 0) (size 1 1) (layers "${side}.Cu"))
        (model "body.step"))`
    )
    const data = new TextEncoder().encode(`(kicad_pcb (version 20241229)
        (gr_rect (start 0 0) (end 30 24) (layer "Edge.Cuts"))
        ${parts.join(' ')}
        (footprint "Label" (layer "F.Cu") (at 3 2) (property "Reference" "Q1#2")))`).buffer
    const doc = KicadParser.parseArrayBuffer(fileName, data)
    const scene = PcbScene3dBuilder.build(doc, {
        sessionAssets: [
            { name: 'body.step', relativePath: 'body.step', format: 'step' }
        ]
    })
    const keys = doc
        .filter((row) => row.type === 'pcb_component')
        .slice(0, 2)
        .map((row) => row.pcb_component_id)
    assert.equal(new Set(keys).size, 2)
    assert.deepEqual(
        scene.components.map((c) => c.componentKey),
        [...keys, undefined]
    )
    assert.deepEqual(
        scene.externalPlacements.map((p) => p.componentKey),
        keys
    )
    assert.deepEqual(
        scene.externalPlacements.map((p) => p.mountSide),
        ['top', 'bottom']
    )
    assert.deepEqual(
        scene.externalPlacements.map((p) => p.designator),
        ['Q1', 'Q1']
    )
    const fallback = PcbScene3dBuilder.build(doc)
    assert.deepEqual(
        fallback.components.map((c) => c.componentKey),
        [...keys, undefined]
    )
    near(
        fallback.components[0].positionMil.x -
            scene.components[0].positionMil.x,
        1
    )
    assert.equal(doc.pcb.components[0].componentKey, undefined)
    const unwrapped = PcbScene3dBuilder.build({ pcb: doc.pcb })
    assert.equal(
        new Set(unwrapped.components.map((c) => c.componentKey || c.designator))
            .size,
        3
    )
})
