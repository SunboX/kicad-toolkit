// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { KicadWorkerClient } from '../src/convergence/KicadWorkerClient.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'

const ENCODER = new TextEncoder()
const MODEL = Uint8Array.of(0x49, 0x53, 0x4f, 0x2d, 1, 2, 3, 4)
const BOARD =
    '(kicad_pcb (version 20221018) (generator neutral)' +
    ' (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))' +
    ' (gr_rect (start 0 0) (end 40 30) (layer "Edge.Cuts") (width 0.1)))'

/**
 * Encodes one sheet that shows a text.
 * @param {string} text Text on the sheet.
 * @returns {Uint8Array} Sheet bytes.
 */
function sheet(text) {
    return ENCODER.encode(
        '(kicad_sch (version 20230121) (generator neutral) (paper "A4")' +
            ` (lib_symbols) (text "${text}" (at 20 20 0)` +
            ' (effects (font (size 1.27 1.27)))))'
    )
}

/**
 * Returns the files of one invented project.
 * @returns {Record<string, Uint8Array>} File bytes by path.
 */
function projectFiles() {
    return {
        'neutral.kicad_pro': ENCODER.encode('{"meta":{"version":1}}'),
        'neutral.kicad_sch': sheet('ONE'),
        'neutral.kicad_pcb': ENCODER.encode(BOARD),
        'models/body.step': MODEL,
        'notes.txt': ENCODER.encode('Invented notes.')
    }
}

/**
 * Changes one payload byte of a member that is stored without compression.
 * @param {Uint8Array} archive Archive bytes.
 * @param {Uint8Array} content Member bytes.
 * @returns {Uint8Array} Archive with one damaged member.
 */
function damage(archive, content) {
    const damaged = archive.slice()
    const offset = damaged.findIndex((_, index) =>
        content.every((value, step) => damaged[index + step] === value)
    )
    assert.ok(offset > 0)
    damaged[offset + content.byteLength - 1] ^= 0xff
    return damaged
}

/**
 * Lists the source names of the documents of a project.
 * @param {Record<string, any>} project Canonical project.
 * @returns {string[]} File names.
 */
function names(project) {
    return project.documents.map((document) => document.source.fileName)
}

/**
 * Lists the texts that a project shows on its sheets.
 * @param {Record<string, any>} project Canonical project.
 * @returns {string[]} Sheet texts.
 */
function texts(project) {
    return project.documents.flatMap((document) =>
        document.model
            .filter((element) => element.type === 'schematic_text')
            .map((element) => element.text)
    )
}

/**
 * Lists the error and warning rows of a project in short form.
 * @param {{ code: string, severity: string, source: string }[]} rows Diagnostics.
 * @returns {string[]} Code, severity, and source of each row.
 */
function summary(rows) {
    return rows
        .filter(({ code }) => code.startsWith('ERR_'))
        .map(({ code, severity, source }) => [code, severity, source].join(' '))
}

test('an archive opens like the folder that it holds', () => {
    const files = projectFiles()
    const options = { decodeAssets: 'full' }
    const zipped = ProjectLoader.load(
        [{ name: 'neutral.zip', data: zipSync(files) }],
        options
    )
    const folder = ProjectLoader.load(
        Object.entries(files).map(([name, data]) => ({
            name: `neutral/${name}`,
            data
        })),
        options
    )

    assert.deepEqual(names(zipped), [
        'neutral/neutral.kicad_sch',
        'neutral/neutral.kicad_pcb'
    ])
    assert.deepEqual(texts(zipped), ['ONE'])
    assert.deepEqual(zipped.documents, folder.documents)
    assert.deepEqual(zipped.assets, folder.assets)
    assert.deepEqual(zipped.diagnostics, folder.diagnostics)
    assert.equal(zipped.project.name, 'neutral/neutral.kicad_pro')
    assert.deepEqual(zipped.source.entryNames, ['neutral.zip'])
    assert.equal(zipped.statistics.entryCount, 1)
    assert.equal(zipped.statistics.expandedEntryCount, 5)
})

test('archives open from every payload type, stored and deflated', async () => {
    for (const level of [0, 6]) {
        const archive = zipSync({ 'one.kicad_sch': sheet('ONE') }, { level })
        const framed = new Uint8Array(archive.byteLength + 7)
        framed.set(archive, 5)
        for (const data of [
            archive,
            archive.buffer.slice(
                archive.byteOffset,
                archive.byteOffset + archive.byteLength
            ),
            framed.subarray(5, 5 + archive.byteLength)
        ]) {
            const entries = [{ name: 'set/Archive.ZIP', data }]
            assert.equal(ProjectLoader.supports(entries), true)
            const project = await ProjectLoader.loadAsync(entries, {
                worker: false
            })
            assert.deepEqual(names(project), ['set/Archive/one.kicad_sch'])
            assert.deepEqual(texts(project), ['ONE'])
        }
    }
})

test('a damaged file costs neither the other documents nor its own name', () => {
    const bad = sheet('BAD')
    const files = { 'good.kicad_sch': sheet('GOOD'), 'bad.kicad_sch': bad }
    const archive = damage(zipSync(files, { level: 0 }), bad)
    const project = ProjectLoader.load([{ name: 'set.zip', data: archive }])

    assert.deepEqual(names(project), ['set/good.kicad_sch'])
    assert.deepEqual(summary(project.diagnostics), [
        'ERR_ARCHIVE_INVALID error set/bad.kicad_sch'
    ])
    assert.equal(project.statistics.failureCount, 1)

    const alone = damage(zipSync({ 'bad.kicad_sch': bad }, { level: 0 }), bad)
    assert.throws(
        () => ProjectLoader.load([{ name: 'alone.zip', data: alone }]),
        (error) => {
            assert.equal(error.code, 'ERR_ARCHIVE_INVALID')
            assert.equal(error.source, 'alone/bad.kicad_sch')
            assert.match(error.message, /damaged in its ZIP archive/u)
            assert.deepEqual(summary(error.details.diagnostics), [
                'ERR_ARCHIVE_INVALID error alone/bad.kicad_sch'
            ])
            return true
        }
    )
})

test('a project without a readable document names every reason', () => {
    const data = zipSync({
        'one.kicad_sch': ENCODER.encode('(kicad_sch'),
        'two.kicad_pcb': ENCODER.encode('no board')
    })
    assert.throws(
        () => ProjectLoader.load([{ name: 'none.zip', data }]),
        (error) => {
            assert.equal(error.code, 'ERR_KICAD_PROJECT')
            assert.equal(error.details.failureCount, 2)
            assert.deepEqual(
                error.details.diagnostics.map((row) => row.source),
                ['none/one.kicad_sch', 'none/two.kicad_pcb']
            )
            return true
        }
    )
})

test('a damaged companion is only warned about when its bytes are needed', () => {
    const archive = damage(
        zipSync(
            { 'good.kicad_sch': sheet('GOOD'), 'body.step': MODEL },
            { level: 0 }
        ),
        MODEL
    )
    const load = (decodeAssets) =>
        ProjectLoader.load([{ name: 'model.zip', data: archive }], {
            decodeAssets
        })

    assert.deepEqual(summary(load('metadata').diagnostics), [])
    assert.equal(load('metadata').assets[0].byteLength, MODEL.byteLength)
    const full = load('full')
    assert.deepEqual(names(full), ['model/good.kicad_sch'])
    assert.deepEqual(summary(full.diagnostics), [
        'ERR_ARCHIVE_INVALID warning model/body.step'
    ])
    assert.equal(full.statistics.failureCount, 0)
    assert.equal(full.assets[0].data, null)
})

test('an unreadable archive is named and leaves the other entries open', () => {
    const valid = zipSync({ 'one.kicad_sch': sheet('ONE') })
    const crowded = zipSync({
        'a.txt': MODEL,
        'b.txt': MODEL,
        'c.txt': MODEL,
        'one.kicad_sch': sheet('ONE')
    })
    const cases = [
        ['ERR_ARCHIVE_INVALID', ENCODER.encode('no archive at all')],
        ['ERR_ARCHIVE_INVALID', valid.slice(0, valid.byteLength - 8)],
        ['ERR_ARCHIVE_INVALID', new Uint8Array()],
        ['ERR_ARCHIVE_PATH', zipSync({ '../one.kicad_sch': sheet('ONE') })],
        ['ERR_ARCHIVE_LIMIT_EXCEEDED', crowded]
    ]
    const options = {
        archiveLimits: { maxEntries: 3 },
        decodeAssets: 'metadata'
    }
    for (const [code, data] of cases) {
        const archive = { name: 'demo-backups/broken.zip', data }
        const project = ProjectLoader.load(
            [{ name: 'demo.kicad_sch', data: sheet('LOOSE') }, archive],
            options
        )
        assert.deepEqual(names(project), ['demo.kicad_sch'])
        assert.deepEqual(summary(project.diagnostics), [
            `${code} error demo-backups/broken.zip`
        ])
        assert.deepEqual(
            project.assets.map((asset) => asset.name),
            ['demo-backups/broken.zip']
        )
        assert.throws(
            () => ProjectLoader.load([archive], options),
            (error) => {
                assert.equal(error.code, code)
                assert.equal(error.source, 'demo-backups/broken.zip')
                assert.deepEqual(summary(error.details.diagnostics), [
                    `${code} error demo-backups/broken.zip`
                ])
                return true
            }
        )
    }
})

test('an archive inside an archive stays a closed companion', () => {
    const inner = zipSync({ 'inner.kicad_sch': sheet('INNER') })
    const data = zipSync({
        'outer.kicad_sch': sheet('OUTER'),
        'more/inner.zip': inner
    })
    const project = ProjectLoader.load([{ name: 'outer.zip', data }], {
        decodeAssets: 'full'
    })
    assert.deepEqual(names(project), ['outer/outer.kicad_sch'])
    assert.deepEqual(summary(project.diagnostics), [])
    assert.deepEqual(
        project.assets.map((asset) => [asset.name, asset.data]),
        [['outer/more/inner.zip', inner]]
    )

    const only = [{ name: 'only.zip', data: zipSync({ 'inner.zip': inner }) }]
    assert.equal(ProjectLoader.supports(only), false)
    assert.throws(
        () => ProjectLoader.load(only),
        (error) =>
            error?.code === 'ERR_ARCHIVE_LIMIT_EXCEEDED' &&
            error.source === 'only/inner.zip' &&
            error.details.limit === 'maxArchiveDepth'
    )
})

test('hidden members are left out and an unpacked copy is used once', () => {
    const data = zipSync({
        'one.kicad_sch': sheet('ONE'),
        'two.kicad_sch': sheet('TWO'),
        '__MACOSX/._one.kicad_sch': MODEL,
        '.history/one.kicad_sch': sheet('OLD')
    })
    const project = ProjectLoader.load(
        [
            { name: 'set/copy.zip', data },
            { name: 'set/copy/one.kicad_sch', data: sheet('EDITED') }
        ],
        { decodeAssets: 'full' }
    )

    assert.deepEqual(names(project), [
        'set/copy/two.kicad_sch',
        'set/copy/one.kicad_sch'
    ])
    assert.deepEqual(texts(project), ['TWO', 'EDITED'])
    assert.deepEqual(project.assets, [])
    assert.deepEqual(summary(project.diagnostics), [])
})

test('files with a shared suffix are recognized by how they begin', () => {
    const cases = [
        ['one.net', '(export (version "E") (components) (nets))', true],
        ['one.net', '[\nR1\nAXIAL\n1K\n]\n(\nGND\nR1-1\n)\n', false],
        ['one.net', 'Neutral netlist\nR1 1 2\n', false],
        ['one.cmp', '(cmp (component (ref "R1") (footprint "R")))', true],
        ['one.cmp', 'compare result: equal\n', false],
        ['one.lib', 'EESchema-LIBRARY Version 2.4\n#encoding utf-8\n', true],
        ['one.lib', '* Models\n.SUBCKT NEUTRAL 1 2\n.ENDS\n', false],
        ['one.lib', '!<arch>\n\u0000\u0001', false],
        ['one.dcm', 'EESchema-DOCLIB  Version 2.0\n#\n', true],
        ['one.dcm', 'invented\n', false],
        ['one.mod', 'PCBNEW-LibModule-V1  2012-01-01\n$INDEX\n', true],
        ['one.mod', '(module R (layer F.Cu))', true],
        ['go.mod', 'module example.invalid/neutral\n\ngo 1.22\n', false]
    ]
    for (const [name, text, expected] of cases) {
        const bytes = ENCODER.encode(text)
        const label = `${name}: ${JSON.stringify(text)}`
        for (const data of [text, bytes, bytes.buffer]) {
            assert.equal(
                Parser.supports({ fileName: name, data }),
                expected,
                label
            )
        }
        assert.equal(
            ProjectLoader.supports([
                { name: 'set.zip', data: zipSync({ [name]: bytes }) }
            ]),
            expected,
            label
        )
        const project = ProjectLoader.load([
            {
                name: 'set.zip',
                data: zipSync({ [name]: bytes, 'a.kicad_sch': sheet('A') })
            }
        ])
        assert.equal(names(project).includes(`set/${name}`), expected, label)
        assert.equal(
            project.assets.some((asset) => asset.name === `set/${name}`),
            !expected,
            label
        )
    }
    assert.throws(
        () => Parser.parse({ fileName: 'go.mod', data: 'module neutral\n' }),
        (error) => error?.code === 'ERR_FORMAT_UNSUPPORTED'
    )
})

test('support is decided without unpacking documents', () => {
    const supports = (files, options) =>
        ProjectLoader.supports([
            { name: 'neutral.zip', data: zipSync(files, options) }
        ])
    const damaged = zipSync({ 'one.kicad_sch': sheet('ONE') })
    damaged.fill(0xff, 45, 60)

    assert.equal(
        ProjectLoader.supports([{ name: 'neutral.zip', data: damaged }]),
        true
    )
    assert.equal(supports({ 'neutral.kicad_pro': MODEL }), false)
    assert.equal(supports({ 'layer.gtl': MODEL, 'notes.txt': MODEL }), false)
    assert.equal(supports({}), false)
    assert.equal(
        ProjectLoader.supports([
            { name: 'neutral.zip', data: ENCODER.encode('no archive') }
        ]),
        false
    )
    assert.equal(
        ProjectLoader.supports([
            { name: 'one.kicad_sch', data: sheet('ONE') },
            { name: '../unsafe.txt', data: MODEL }
        ]),
        false
    )
})

test('worker loading of an archive matches direct loading', async () => {
    const bad = sheet('BAD')
    const data = damage(
        zipSync({ ...projectFiles(), 'bad.kicad_sch': bad }, { level: 0 }),
        bad
    )
    const entries = [{ name: 'neutral.zip', data }]
    const options = { decodeAssets: 'full' }
    const direct = await ProjectLoader.loadAsync(entries, {
        ...options,
        worker: false
    })
    const original = globalThis.Worker
    KicadWorkerClient.dispose()
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    try {
        const worker = await ProjectLoader.loadAsync(entries, {
            ...options,
            worker: true
        })
        assert.deepEqual(summary(worker.diagnostics), [
            'ERR_ARCHIVE_INVALID error neutral/bad.kicad_sch'
        ])
        assert.deepEqual(names(worker), names(direct))
        assert.deepEqual(worker.diagnostics, direct.diagnostics)
        assert.deepEqual(worker.assets, direct.assets)
        assert.deepEqual(worker.statistics, direct.statistics)
    } finally {
        KicadWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
