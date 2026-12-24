// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    KicadExtensionResolver,
    KicadPlainSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { FakeKicadBoard } from './helpers/FakeKicadBoard.mjs'

const VIEW = ['kicad.view-model']
const NATIVE = ['kicad.native-model']

const BOARD_REPORTS = [
    'layerUsage',
    'regionSemantics',
    'fidelityDiagnostics',
    'geometryReadiness',
    'modelReadiness',
    'rigidFlexTopology',
    'routeAnalysis',
    'reviewMetadata',
    'footprintExtractionManifest'
]
const SHEET_REPORTS = ['kicadAst', 'geometryReadiness']
const AREA_EDGES = ['segments', 'contours']

const BOARD = {
    fileName: 'made.kicad_pcb',
    data: FakeKicadBoard.withPart({
        turn: 30,
        drawings: `(zone (net 2) (net_name "B") (layer "B.Cu") (hatch edge 0.5)
            (connect_pads (clearance 0.2)) (min_thickness 0.2) (fill yes)
            (polygon (pts (xy 10 60) (xy 50 60) (xy 50 90) (xy 10 90)))
            (filled_polygon (layer "B.Cu")
                (pts (xy 10 60) (xy 50 60) (xy 50 90) (xy 10 90) (xy 10 60))))`
    })
}
const SHEET = {
    fileName: 'made.kicad_sch',
    data: `(kicad_sch (version 20231120) (generator "made")
        (uuid "00000000-0000-4000-8000-000000000001") (paper "A4")
        (lib_symbols
            (symbol "Made:Box" (in_bom yes) (on_board yes)
                (property "Reference" "U" (at 0 6 0))
                (symbol "Box_0_1"
                    (rectangle (start -5 5) (end 5 -5)
                        (stroke (width 0) (type default)) (fill (type background))))
                (symbol "Box_1_1"
                    (pin input line (at -7.54 0 0) (length 2.54)
                        (name "IN") (number "1")))))
        (wire (pts (xy 40 50) (xy 52.46 50)) (stroke (width 0) (type default))
            (uuid "00000000-0000-4000-8000-000000000002"))
        (label "NET_A" (at 42 50 0)
            (uuid "00000000-0000-4000-8000-000000000003"))
        (symbol (lib_id "Made:Box") (at 60 50 0) (unit 1)
            (uuid "00000000-0000-4000-8000-000000000004")
            (property "Reference" "U1" (at 60 42 0))
            (property "Value" "BOX" (at 60 58 0))
            (pin "1" (uuid "00000000-0000-4000-8000-000000000005"))))`
}

/**
 * Leaves some fields out of a record.
 * @param {Record<string, any>} record Complete record.
 * @param {string[]} names Names of the fields.
 * @returns {Record<string, any>} Copy without them.
 */
function without(record, names) {
    return Object.fromEntries(
        Object.entries(record).filter(([name]) => !names.includes(name))
    )
}

test('the view model is the native model without reports', () => {
    for (const [input, section, reports] of [
        [BOARD, 'pcb', BOARD_REPORTS],
        [SHEET, 'schematic', SHEET_REPORTS]
    ]) {
        const native = Parser.parse(input, { extensions: NATIVE })
        const view = Parser.parse(input, { extensions: VIEW })
        const complete = KicadExtensionResolver.nativeModel(native)
        const reduced = KicadExtensionResolver.nativeModel(view)

        for (const name of reports) {
            assert.ok(Object.hasOwn(complete[section], name), name)
        }
        const expected = without(complete[section], reports)
        const omitted = [...reports]
        if (section === 'pcb') {
            const [outline, ...areas] = expected.polygons
            assert.ok(outline.segments.length > 0)
            assert.equal(areas.length, 1)
            assert.equal(areas[0].segments.length, 4)
            assert.equal(areas[0].contours[0], areas[0].segments)
            expected.polygons = [
                outline,
                ...areas.map((area) => without(area, AREA_EDGES))
            ]
            omitted.push(...AREA_EDGES.map((name) => `polygons.${name}`))
        }
        assert.deepEqual(reduced, { ...complete, [section]: expected })
        assert.deepEqual(view.extensions.kicad.$meta, {
            ...native.extensions.kicad.$meta,
            included: ['kicad.summary', 'kicad.view-model'],
            omitted: omitted.map((name) => `${section}.${name}`)
        })
        assert.deepEqual(view.model, native.model)
        assert.deepEqual(view.assets, native.assets)
        assert.deepEqual(view.diagnostics, native.diagnostics)
        const draw = (model) =>
            section === 'pcb'
                ? ['front', 'back'].map((side) =>
                      KicadPlainSvgRenderer.renderPcb(model, { side })
                  )
                : [KicadPlainSvgRenderer.renderSchematic(model)]
        assert.deepEqual(draw(reduced), draw(complete))
    }
})

test('the canonical model is the same with and without reports', () => {
    for (const input of [BOARD, SHEET]) {
        const complete = Parser.parse(input, { extensions: 'full' })
        for (const extensions of ['none', 'metadata', 'canonical', VIEW]) {
            const document = Parser.parse(input, { extensions })
            assert.deepEqual(document.model, complete.model)
            assert.deepEqual(document.diagnostics, complete.diagnostics)
            assert.deepEqual(
                document.extensions.kicad?.summary || {},
                extensions === 'none' ? {} : complete.extensions.kicad.summary
            )
        }
    }
})

test('the complete native model wins over the view model', () => {
    for (const options of [
        { extensions: [...VIEW, ...NATIVE] },
        { extensions: VIEW, preserveRaw: true }
    ]) {
        const { kicad } = Parser.parse(BOARD, options).extensions
        assert.ok(kicad.native.pcb.routeAnalysis)
        assert.deepEqual(kicad.$meta.included, [
            'kicad.summary',
            'kicad.native-model'
        ])
        assert.deepEqual(kicad.$meta.omitted, [])
    }
})

test('a transferred project has the same content with open source data', () => {
    const entries = [BOARD, SHEET].map(({ fileName, data }) => ({
        name: fileName,
        data
    }))
    const sealed = ProjectLoader.load(entries, { extensions: VIEW })
    const open = ProjectLoader.load(entries, {
        extensions: VIEW,
        transferResult: true
    })

    assert.deepEqual(structuredClone(open), structuredClone(sealed))
    for (const [result, isSealed] of [
        [sealed, true],
        [open, false]
    ]) {
        assert.equal(result.documents.length, 2)
        for (const document of result.documents) {
            const { $meta, native } = document.extensions.kicad
            assert.ok($meta.included.includes('kicad.view-model'))
            assert.ok($meta.omitted.length > 0)
            assert.equal(Object.isFrozen(document.model), true)
            assert.equal(Object.isFrozen(native), isSealed)
        }
    }
})
