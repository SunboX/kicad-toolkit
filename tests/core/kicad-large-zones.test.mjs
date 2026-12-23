// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { Parser } from '../../src/parser.mjs'
import {
    KicadParser,
    PcbInteractionIndex,
    PcbSvgRenderer
} from '../../src/extensions.mjs'
import { Geometry } from '../../src/core/kicad/Geometry.mjs'
import { NumberExtent } from '../../src/core/kicad/NumberExtent.mjs'

// More corners than one function call may take arguments.
const CORNERS = 200_000
const RADIUS = 20
const CENTER = 50

/**
 * Builds the corners of a round area.
 * @returns {{ x: number, y: number }[]}
 */
function corners() {
    return Array.from({ length: CORNERS }, (_, index) => {
        const angle = (index * 2 * Math.PI) / CORNERS
        return {
            x: CENTER + RADIUS * Math.cos(angle),
            y: CENTER + RADIUS * Math.sin(angle)
        }
    })
}

/**
 * Writes a made-up board with one filled zone of very many corners.
 * @returns {ArrayBuffer} File content.
 */
function board() {
    const points = corners()
        .map(({ x, y }) => `(xy ${x.toFixed(6)} ${y.toFixed(6)})`)
        .join(' ')
    return new TextEncoder().encode(`(kicad_pcb (version 20240108)
        (generator "made")
        (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))
        (net 0 "") (net 1 "PLANE")
        (gr_rect (start 0 0) (end 100 100)
            (stroke (width 0.1) (type solid)) (fill none) (layer "Edge.Cuts"))
        (zone (net 1) (net_name "PLANE") (layer "F.Cu") (hatch edge 0.5)
            (connect_pads (clearance 0.2)) (min_thickness 0.2)
            (fill yes (thermal_gap 0.3) (thermal_bridge_width 0.3))
            (polygon (pts (xy 30 30) (xy 70 30) (xy 70 70) (xy 30 70)))
            (filled_polygon (layer "F.Cu") (pts ${points}))))`).buffer
}

test('zones with very many corners are read, drawn, and clicked', () => {
    const model = KicadParser.parseArrayBuffer('made.kicad_pcb', board())
    const polygon = model.pcb.polygons.find(({ netName }) => netName)
    assert.equal(polygon.segments.length, CORNERS)
    assert.equal(polygon.contours[0], polygon.segments)
    assert.match(PcbSvgRenderer.render(model), /class="pcb-zone"/u)

    const items = PcbInteractionIndex.build(model)
    const hits = (x, y) =>
        PcbInteractionIndex.hitTestItems(items, { x, y }, { tolerance: 0.5 })
            .map((item) => item.netName)
            .filter(Boolean)
    assert.deepEqual(hits(CENTER, CENTER), ['PLANE'])
    assert.deepEqual(hits(CENTER + RADIUS + 0.3, CENTER), ['PLANE'])
    assert.deepEqual(hits(CENTER + RADIUS + 5, CENTER), [])
})

test('documents keep zones with very many corners', () => {
    const document = Parser.parse(
        { fileName: 'made.kicad_pcb', data: board() },
        { extensions: ['kicad.native-model'] }
    )
    const { pcb } = document.extensions.kicad.native
    const polygon = pcb.polygons.find(({ netName }) => netName)
    assert.equal(polygon.segments.length, CORNERS)
    assert.equal(polygon.contours[0], polygon.segments)
})

test('distances between areas with very many corners are measured', () => {
    const area = Geometry.polygonGeometry(corners())
    const bounds = Geometry.boundsFromGeometry(area)
    assert.deepEqual(
        [bounds.minX, bounds.maxX].map((value) => Number(value.toFixed(3))),
        [CENTER - RADIUS, CENTER + RADIUS]
    )
    const far = CENTER + RADIUS
    const box = Geometry.polygonGeometry([
        { x: far + 2, y: CENTER - 1 },
        { x: far + 4, y: CENTER - 1 },
        { x: far + 4, y: CENTER + 1 },
        { x: far + 2, y: CENTER + 1 }
    ])
    for (const [first, second] of [
        [area, box],
        [box, area]
    ]) {
        assert.deepEqual(Geometry.clearanceBetweenGeometries(first, second), {
            clearance: 2,
            method: 'analytic'
        })
    }
})

test('clicks measure areas in place instead of copying their corners', () => {
    // A copy for every click and move of the mouse fills the memory.
    const points = corners().slice(0, 1000)
    for (const name of ['map', 'slice', 'filter', Symbol.iterator]) {
        Object.defineProperty(points, name, {
            value: () => assert.fail(`corners are read with ${String(name)}`)
        })
    }
    const area = { kind: 'polygon', points }
    const clearance = (geometry) =>
        Geometry.clearanceBetweenGeometries(geometry, area).clearance
    const start = { x: CENTER + RADIUS + 3, y: CENTER }

    assert.equal(clearance(Geometry.circleGeometry(start, 1)), 2)
    assert.equal(
        clearance({
            kind: 'segment',
            start,
            end: { x: start.x + 4, y: CENTER },
            radius: 0.5
        }),
        2.5
    )
})

test('distances to areas read incomplete corners as before', () => {
    const area = {
        kind: 'polygon',
        points: [{ x: '0', y: 0 }, { x: 10 }, { x: 10, y: 10 }, { y: '10' }]
    }
    const clearance = (x, y, end = null) =>
        Geometry.clearanceBetweenGeometries(
            end
                ? { kind: 'segment', start: { x, y }, end, radius: 0 }
                : Geometry.circleGeometry({ x, y }, 0),
            area
        ).clearance

    assert.equal(clearance(5, 5), 0)
    assert.equal(clearance(13, 14), 5)
    assert.equal(clearance(-2, 5), 2)
    // Both ends lie outside, the segment crosses the area or its corner is
    // closer than its ends are.
    assert.equal(clearance(-5, 5, { x: 15, y: 5 }), 0)
    assert.equal(clearance(9, 13, { x: 13, y: 9 }), 1.414214)
})

test('extents take any count and behave like the functions of Math', () => {
    for (const values of [[], [3], [2, -4, 7], [1, NaN, 2], [-0, 0]]) {
        assert.ok(Object.is(NumberExtent.min(values), Math.min(...values)))
        assert.ok(Object.is(NumberExtent.max(values), Math.max(...values)))
    }
    const many = Array.from({ length: CORNERS }, (_, index) => index)
    assert.equal(NumberExtent.min(many), 0)
    assert.equal(NumberExtent.max(many), CORNERS - 1)
})
