// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    CircuitJsonKicadModExporter,
    CircuitJsonKicadProjectExporter,
    SExpressionParser,
    SExpressionTree,
    SelectedPartKicadExportAdapter
} from '../../src/extensions.mjs'

/** A made-up part whose drawing has an arc. */
const MODEL = [
    {
        type: 'source_component',
        source_component_id: 'source',
        ftype: 'simple_chip',
        name: 'U1'
    },
    {
        type: 'pcb_component',
        pcb_component_id: 'part',
        source_component_id: 'source',
        center: { x: 5, y: 5 },
        layer: 'top',
        rotation: 0,
        width: 2,
        height: 2
    },
    {
        type: 'pcb_silkscreen_path',
        pcb_silkscreen_path_id: 'arc',
        pcb_component_id: 'part',
        layer: 'top',
        shape: 'arc',
        start: { x: 4, y: 5 },
        mid: { x: 5, y: 6 },
        end: { x: 6, y: 5 },
        route: [
            { x: 4, y: 5 },
            { x: 5, y: 6 },
            { x: 6, y: 5 }
        ],
        stroke_width: 0.2
    }
]

/**
 * Reads a file of an export.
 * @param {{ bytes: Uint8Array }} entry Exported file.
 * @returns {Array} Tree of the file.
 */
function treeOf(entry) {
    return SExpressionParser.parse(new TextDecoder().decode(entry.bytes))
}

/**
 * Verifies the version of footprint files. KiCad reads the arcs of a file
 * without a version as those of version 5 and does not open it.
 */
test('footprint files state the version of their format', () => {
    const project = CircuitJsonKicadProjectExporter.export(MODEL).entries
    const file = (ending) =>
        treeOf(project.find(({ path }) => path.endsWith(ending)))
    const board = file('.kicad_pcb')
    const version = SExpressionTree.child(board, 'version')
    const footprints = [
        treeOf(CircuitJsonKicadModExporter.export(MODEL).entry),
        file('.kicad_mod')
    ]

    assert.ok(version[1] >= 20210925)
    for (const footprint of footprints) {
        assert.equal(SExpressionTree.children(footprint, 'fp_arc').length, 1)
        // KiCad expects the version right after the name.
        assert.deepEqual(footprint[2], version)
        assert.equal(footprint[3][0], 'generator')
    }
    // On a board the version of the board counts.
    const placed = SExpressionTree.child(board, 'footprint')
    assert.equal(SExpressionTree.children(placed, 'version').length, 0)
})

/**
 * Verifies the footprint that is built from native board data.
 */
test('footprint files of native parts state their version too', () => {
    const { footprint } = SelectedPartKicadExportAdapter.adapt(
        {
            designator: 'U1',
            footprint: {
                component: { x: 0, y: 0 },
                pads: [],
                arcs: [{ x: 0, y: 0, radius: 40, startAngle: 0, endAngle: 90 }]
            }
        },
        { partName: 'MADE' }
    )
    const { rawNode } = footprint

    assert.equal(rawNode[2][0], 'version')
    assert.equal(SExpressionTree.children(rawNode, 'fp_arc').length, 1)
})
