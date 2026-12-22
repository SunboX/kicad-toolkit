// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonKicadProjectExporter } from '../../src/legacy-parser.mjs'
import { Parser } from '../../src/parser.mjs'

/**
 * Exports a made-up board with one model and lists the scales in it.
 * @param {object} cad Fields of the CAD component.
 * @returns {string[]}
 */
function exportedScales(cad) {
    const result = CircuitJsonKicadProjectExporter.export(
        [
            {
                type: 'pcb_board',
                pcb_board_id: 'board_1',
                center: { x: 0, y: 0 },
                width: 40,
                height: 30
            },
            {
                type: 'source_component',
                source_component_id: 'source_u1',
                name: 'U1'
            },
            {
                type: 'pcb_component',
                pcb_component_id: 'pcb_u1',
                source_component_id: 'source_u1',
                center: { x: 10, y: 10 },
                layer: 'top',
                rotation: 0
            },
            {
                type: 'cad_component',
                cad_component_id: 'cad_u1',
                pcb_component_id: 'pcb_u1',
                position: { x: 10, y: 10, z: 0 },
                ...cad
            }
        ],
        { projectName: 'Units' }
    )
    const board = result.entries.find((entry) =>
        entry.path.endsWith('.kicad_pcb')
    )
    return modelScales(new TextDecoder().decode(board.bytes))
}

/**
 * Lists the scales of the models in a KiCad file.
 * @param {string} text KiCad source.
 * @returns {string[]}
 */
function modelScales(text) {
    return [
        ...text.matchAll(/\(model[\s\S]*?\(scale\s*\(xyz\s+([^)]*)\)/gu)
    ].map((match) => match[1].trim())
}

test('models keep their size when KiCad counts their format in its own unit', () => {
    for (const [cad, scale] of [
        [
            { model_wrl_url: 'body.wrl', model_unit_to_mm_scale_factor: 2.54 },
            '1 1 1'
        ],
        [
            { model_wrl_url: 'body.wrl', model_unit_to_mm_scale_factor: 1 },
            '0.393701 0.393701 0.393701'
        ],
        [{ model_wrl_url: 'body.wrl' }, '0.393701 0.393701 0.393701'],
        [
            { model_step_url: 'body.step', model_unit_to_mm_scale_factor: 2 },
            '2 2 2'
        ],
        [{ model_step_url: 'body.step' }, '1 1 1'],
        [
            { model_glb_url: 'body.glb', model_unit_to_mm_scale_factor: 1000 },
            '1 1 1'
        ],
        [
            {
                model_gltf_url: 'body.gltf',
                model_unit_to_mm_scale_factor: 1000
            },
            '1 1 1'
        ],
        [{ model_glb_url: 'body.glb' }, '0.001 0.001 0.001'],
        [
            {
                model_wrl_url: 'body.wrl',
                model_scale: { x: 0.5, y: 1, z: 2 },
                model_unit_to_mm_scale_factor: 2.54
            },
            '0.5 1 2'
        ]
    ]) {
        assert.deepEqual(exportedScales(cad), [scale], JSON.stringify(cad))
    }
})

test('the scale of models survives the way to CircuitJSON and back', () => {
    for (const name of ['body.wrl', 'body.glb', 'body.gltf', 'body.step']) {
        assert.deepEqual(returnedScales(name), ['1 2 0.5'], name)
    }
})

/**
 * Brings a made-up board to CircuitJSON and back and lists its scales.
 * @param {string} modelName File name of the model.
 * @returns {string[]}
 */
function returnedScales(modelName) {
    const document = Parser.parse({
        fileName: 'units.kicad_pcb',
        data: `(kicad_pcb (version 20241229)
            (gr_rect (start 0 0) (end 30 20) (stroke (width 0.1) (type solid))
                (fill none) (layer "Edge.Cuts"))
            (footprint "Made:Body" (layer "F.Cu") (at 10 10)
                (property "Reference" "U1" (at 0 -3 0) (layer "F.SilkS"))
                (model "${modelName}" (offset (xyz 0 0 0)) (scale (xyz 1 2 0.5))
                    (rotate (xyz 0 0 0)))))`
    })
    const result = CircuitJsonKicadProjectExporter.export(document.model, {
        projectName: 'Units'
    })
    const board = result.entries.find((entry) =>
        entry.path.endsWith('.kicad_pcb')
    )

    return [...new Set(modelScales(new TextDecoder().decode(board.bytes)))]
}
