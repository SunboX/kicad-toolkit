// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { KicadWorkerClient } from '../src/convergence/KicadWorkerClient.mjs'
import {
    KicadExtensionResolver,
    PcbSvgRenderer,
    SchematicSvgRenderer
} from '../src/extensions.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'

const ENCODER = new TextEncoder()
const SHEET = 'neutral.kicad_sch'
const SECOND_SHEET = 'neutral-power.kicad_sch'
const BOARD = 'neutral.kicad_pcb'
const FILES = [SHEET, SECOND_SHEET, BOARD]
const VIEW = { worker: false, extensions: ['kicad.view-model'] }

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
        [SHEET]: sheet('ONE'),
        [SECOND_SHEET]: sheet('TWO'),
        [BOARD]: ENCODER.encode(
            '(kicad_pcb (version 20221018) (generator neutral)' +
                ' (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user))' +
                ' (net 0 "") (net 1 "ALPHA")' +
                ' (gr_rect (start 0 0) (end 40 30) (layer "Edge.Cuts") (width 0.1))' +
                ' (segment (start 5 5) (end 20 5) (width 0.3) (layer "F.Cu") (net 1)))'
        ),
        'neutral.kicad_pro': ENCODER.encode('{"meta":{"version":1}}'),
        'notes.txt': ENCODER.encode('Invented notes.')
    }
}

/**
 * Turns files into project entries.
 * @param {Record<string, Uint8Array>} files File bytes by path.
 * @returns {{ name: string, data: Uint8Array }[]} Project entries.
 */
function entriesOf(files) {
    return Object.entries(files).map(([name, data]) => ({ name, data }))
}

/**
 * Creates a viewer that chooses one file and keeps what it gets.
 * @param {string | undefined} name Chosen file.
 * @param {(native: Record<string, any>) => unknown} [read] What it takes from the model.
 * @returns {{ option: object, offered: string[][], seen: object[] }}
 */
function viewer(name, read = () => undefined) {
    const offered = []
    const seen = []
    return {
        offered,
        seen,
        option: {
            select: (fileNames) => {
                offered.push(fileNames)
                return name
            },
            onNativeModel: (native, fileName) =>
                seen.push({ fileName, value: read(native) })
        }
    }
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
 * Lists the files of a project in the order in which they were read.
 * @param {{ stage: string, detail?: string }[]} rows Progress rows.
 * @returns {string[]} File names.
 */
function readOrder(rows) {
    return rows
        .filter((row) => row.stage === 'project' && row.detail)
        .map((row) => row.detail)
}

/**
 * Encodes one board whose tracks belong to the given nets.
 * @param {string[]} netNames Names of the nets.
 * @param {(name: string, index: number) => string} reference How a track states its net.
 * @param {string} [list] List of the nets, which newer files leave out.
 * @returns {Uint8Array} Board bytes.
 */
function boardWithNets(netNames, reference, list = '') {
    return ENCODER.encode(
        '(kicad_pcb (version 20221018) (generator neutral)' +
            ' (layers (0 "F.Cu" signal) (31 "B.Cu" signal) (44 "Edge.Cuts" user)) ' +
            list +
            ' (gr_rect (start 0 0) (end 40 30) (layer "Edge.Cuts") (width 0.1))' +
            netNames
                .map(
                    (name, index) =>
                        ` (segment (start 5 ${index + 2}) (end 20 ${index + 2})` +
                        ` (width 0.3) (layer "F.Cu") (net ${reference(name, index)}))`
                )
                .join('') +
            ')'
    )
}

test('a viewer learns how the document will name the nets of a board', async () => {
    const netNames = ['/A-B', '/A_B', '+3V3', '/1V8', 'GND', '~{RESET}', 'Ä']
    const boards = {
        'listed.kicad_pcb': boardWithNets(
            netNames,
            (name, index) => String(index + 1),
            ['', ...netNames]
                .map((name, index) => `(net ${index} "${name}")`)
                .join(' ')
        ),
        'unlisted.kicad_pcb': boardWithNets(netNames, (name) => `"${name}"`)
    }

    for (const [name, data] of Object.entries(boards)) {
        const seen = []
        const { documents } = await ProjectLoader.loadAsync(
            entriesOf({ [name]: data, [SHEET]: sheet('ONE') }),
            {
                ...VIEW,
                firstDocument: {
                    select: () => name,
                    onNativeModel: (native, fileName, sourceNets) =>
                        seen.push(...sourceNets)
                }
            }
        )
        const rows = documents
            .find((document) => document.source.fileName === name)
            .model.filter((element) => element.type === 'source_net')
        const names = (nets) => nets.map((net) => [net.name, net.raw_name])

        assert.equal(rows.length, netNames.length, name)
        assert.deepEqual(names(seen), names(rows), name)
        assert.deepEqual(
            rows.map((net) => net.raw_name || net.name),
            netNames,
            name
        )
        assert.equal(new Set(rows.map((net) => net.name)).size, rows.length)
    }
})

test('a viewer gets no nets of a sheet', async () => {
    const seen = []
    await ProjectLoader.loadAsync(entriesOf(projectFiles()), {
        ...VIEW,
        firstDocument: {
            select: () => SHEET,
            onNativeModel: (native, fileName, sourceNets) =>
                seen.push([fileName, sourceNets])
        }
    })

    assert.deepEqual(seen, [[SHEET, []]])
})

test('a viewer has one file read first without changing the project', async () => {
    const plain = await ProjectLoader.loadAsync(entriesOf(projectFiles()), VIEW)
    for (const name of FILES) {
        const { option, offered, seen } = viewer(name)
        const rows = []
        const project = await ProjectLoader.loadAsync(
            entriesOf(projectFiles()),
            {
                ...VIEW,
                firstDocument: option,
                onProgress: (row) => rows.push(row)
            }
        )

        assert.deepEqual(offered, [FILES])
        assert.deepEqual(
            seen.map((call) => call.fileName),
            [name]
        )
        assert.deepEqual(names(project), FILES)
        assert.deepEqual(project, plain)
        assert.deepEqual(readOrder(rows), [
            name,
            ...FILES.filter((other) => other !== name)
        ])
    }
})

test('a viewer draws the pictures of the finished documents', () => {
    for (const [name, render] of [
        [BOARD, (native) => PcbSvgRenderer.render(native, { side: 'top' })],
        [SECOND_SHEET, (native) => SchematicSvgRenderer.render(native)]
    ]) {
        const { option, seen } = viewer(name, render)
        const project = ProjectLoader.load(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument: option
        })
        const native = KicadExtensionResolver.nativeModel(
            project.documents[FILES.indexOf(name)]
        )

        assert.match(seen[0].value, /<svg\b/u)
        assert.equal(seen[0].value, render(native))
    }
})

test('without a choice the files are read in their order', async () => {
    for (const name of [undefined, null, '', 'missing.kicad_pcb']) {
        const { option, offered, seen } = viewer(name)
        const rows = []
        await ProjectLoader.loadAsync(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument: option,
            onProgress: (row) => rows.push(row)
        })
        assert.deepEqual([offered, seen], [[FILES], []])
        assert.deepEqual(readOrder(rows), FILES)
    }
})

test('a file in an archive can be read first', () => {
    const { option, offered, seen } = viewer(`neutral/${BOARD}`)
    const project = ProjectLoader.load(
        [{ name: 'neutral.zip', data: zipSync(projectFiles()) }],
        { ...VIEW, firstDocument: option }
    )
    assert.deepEqual(
        offered[0],
        FILES.map((name) => `neutral/${name}`)
    )
    assert.deepEqual(names(project), offered[0])
    assert.equal(seen.length, 1)
})

test('messages about files keep the order of the files', () => {
    const files = {
        ...projectFiles(),
        [SHEET]: ENCODER.encode('(kicad_sch'),
        [BOARD]: ENCODER.encode('(kicad_pcb')
    }
    const { option, seen } = viewer(BOARD)
    const plain = ProjectLoader.load(entriesOf(files), VIEW)
    const project = ProjectLoader.load(entriesOf(files), {
        ...VIEW,
        firstDocument: option
    })
    // The readable sheet has a message of its own between the two others.
    assert.deepEqual(
        plain.diagnostics.map((row) => row.source),
        [SHEET, '', BOARD]
    )
    assert.deepEqual(project, plain)
    assert.equal(project.statistics.failureCount, 2)
    assert.equal(project.statistics.parsedEntryCount, 1)
    assert.deepEqual(seen, [])
})

test('an error of the viewer ends the load and does not count for its file', async () => {
    const failure = new RangeError('The viewer has no room.')
    const firstDocument = {
        select: () => BOARD,
        onNativeModel: () => {
            throw failure
        }
    }
    await assert.rejects(
        ProjectLoader.loadAsync(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument
        }),
        (error) => error === failure
    )
    assert.throws(
        () =>
            ProjectLoader.load(entriesOf(projectFiles()), {
                ...VIEW,
                firstDocument
            }),
        (error) =>
            error?.code === 'ERR_KICAD_PROJECT' &&
            error.message === failure.message
    )
})

test('the choice of a viewer needs both functions', () => {
    for (const firstDocument of [
        BOARD,
        [],
        {},
        { select: () => BOARD },
        { onNativeModel: () => {} },
        { select: BOARD, onNativeModel: () => {} }
    ]) {
        assert.throws(
            () =>
                ProjectLoader.load(entriesOf(projectFiles()), {
                    ...VIEW,
                    firstDocument
                }),
            (error) => error?.code === 'ERR_PROJECT_INPUT'
        )
    }
    assert.equal(
        ProjectLoader.load(entriesOf(projectFiles()), {
            ...VIEW,
            firstDocument: undefined
        }).documents.length,
        3
    )
})

test('a worker of the toolkit reads the files in their order', async () => {
    const original = globalThis.Worker
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    const { option, offered, seen } = viewer(BOARD)
    try {
        const project = await ProjectLoader.loadAsync(
            entriesOf(projectFiles()),
            { ...VIEW, worker: true, firstDocument: option }
        )
        assert.equal(project.documents.length, 3)
        assert.deepEqual([offered, seen], [[], []])
    } finally {
        KicadWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
