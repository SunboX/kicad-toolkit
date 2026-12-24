// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { ToolkitLoopbackWorker } from 'circuitjson-toolkit/testing'
import { zipSync } from 'fflate'

import { KicadWorkerClient } from '../src/convergence/KicadWorkerClient.mjs'
import { Parser } from '../src/parser.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { FakeKicadBoard } from './helpers/FakeKicadBoard.mjs'

const ENCODER = new TextEncoder()

/**
 * Repeats made-up nodes.
 * @param {number} count Number of nodes.
 * @param {(index: number) => string} write Writes one node.
 * @returns {string}
 */
function repeat(count, write) {
    return Array.from({ length: count }, (_, index) => write(index)).join('\n')
}

/**
 * Writes a board with many parts and tracks.
 * @param {number} count Number of parts.
 * @returns {string}
 */
function board(count) {
    return FakeKicadBoard.withNodes(
        repeat(
            count,
            (
                index
            ) => `(footprint "Made:Part" (layer "F.Cu") (at ${index % 80} ${index % 60})
                (property "Reference" "R${index}" (at 0 -4) (layer "F.SilkS")
                    (effects (font (size 1 1) (thickness 0.15))))
                (pad "1" smd rect (at -1 0) (size 1 1) (layers "F.Cu") (net 1 "A"))
                (pad "2" smd rect (at 1 0) (size 1 1) (layers "F.Cu") (net 2 "B")))
                (segment (start ${index % 80} 1) (end ${index % 80} 9) (width 0.2) (layer "F.Cu") (net 1))`
        )
    )
}

/**
 * Writes a sheet with many symbols and wires.
 * @param {number} count Number of symbols.
 * @returns {string}
 */
function sheet(count) {
    const effects = '(effects (font (size 1.27 1.27)))'

    return `(kicad_sch (version 20230121) (generator made) (paper "A4")
        (lib_symbols (symbol "Made:R" (pin passive line (at 0 3.81 270) (length 1.27)
            (name "~" ${effects}) (number "1" ${effects}))))
        ${repeat(
            count,
            (
                index
            ) => `(symbol (lib_id "Made:R") (at ${index % 200} ${index % 150} 0) (unit 1)
                (uuid 00000000-0000-0000-0000-${String(index).padStart(12, '0')})
                (property "Reference" "R${index}" (at 0 0 0) ${effects})
                (property "Value" "10k" (at 0 2 0) ${effects}))
                (wire (pts (xy ${index % 200} 10) (xy ${index % 200} 20)) (stroke (width 0) (type default)))`
        )})`
}

/**
 * Writes a library with many symbols.
 * @param {number} count Number of symbols.
 * @returns {string}
 */
function library(count) {
    const effects = '(effects (font (size 1.27 1.27)))'

    return `(kicad_symbol_lib (version 20220914) (generator made)
        ${repeat(
            count,
            (index) => `(symbol "Part${index}" (in_bom yes) (on_board yes)
                (property "Reference" "U" (at 0 5 0) ${effects})
                (property "Value" "Part${index}" (at 0 -5 0) ${effects})
                (symbol "Part${index}_1_1"
                    (rectangle (start -5 5) (end 5 -5) (stroke (width 0.25) (type default)) (fill (type background)))
                    (pin input line (at -7.62 0 0) (length 2.54) (name "IN" ${effects}) (number "1" ${effects}))))`
        )})`
}

/**
 * Turns texts into project entries.
 * @param {Record<string, string>} files Texts by file name.
 * @returns {{ name: string, data: Uint8Array }[]}
 */
function entriesOf(files) {
    return Object.entries(files).map(([name, text]) => ({
        name,
        data: ENCODER.encode(text)
    }))
}

/**
 * Loads files and collects the rows about their documents.
 * @param {{ name: string, data: Uint8Array }[]} entries Project entries.
 * @param {Record<string, any>} [options] Loader options.
 * @returns {Promise<{ project: Record<string, any>, rows: Record<string, any>[] }>}
 */
async function load(entries, options = {}) {
    const rows = []
    const project = await ProjectLoader.loadAsync(entries, {
        worker: false,
        documentProgress: true,
        onProgress: (row) => rows.push(row),
        ...options
    })

    return { project, rows: rows.filter(({ stage }) => stage === 'project') }
}

/**
 * Sets a clock on which every report comes late enough for a row.
 * @param {import('node:test').TestContext} t Running test.
 * @returns {void}
 */
function hastenClock(t) {
    let now = 0
    t.mock.method(Date, 'now', () => (now += 50))
}

for (const [fileName, text, phases] of [
    ['board.kicad_pcb', board(1500), ['decode', 'project', 'adapt']],
    ['sheet.kicad_sch', sheet(1500), ['decode', 'project', 'adapt']],
    ['library.kicad_sym', library(1500), ['decode', 'project', 'adapt']]
]) {
    test(`a large ${fileName} tells how far it is`, async (t) => {
        const entries = entriesOf({ [fileName]: text })
        const expected = ProjectLoader.load(entries)
        hastenClock(t)
        const { project, rows } = await load(entries)

        assert.deepEqual(project, expected)
        const inside = rows.filter(({ document }) => document)
        assert.ok(inside.every(({ detail }) => detail === fileName))
        assert.deepEqual(
            [...new Set(inside.map(({ document }) => document.phase))],
            [...phases, 'validate']
        )

        // The symbols and footprints are counted.
        const last = inside.findLast(
            ({ document }) => document.phase === 'project' && document.total
        )
        assert.equal(last.document.completed, 1500)
        assert.equal(last.document.total, 1500)

        // Some steps run in one piece, but none is most of the work.
        const { total } = rows[0].work
        const ways = rows.slice(1).map(({ work }, index) => {
            assert.equal(work.total, total)
            return (work.completed - rows[index].work.completed) / total
        })
        assert.ok(rows.length > 60, rows.length + ' rows')
        assert.ok(Math.min(...ways) >= 0)
        assert.ok(Math.max(...ways) < 0.2, ways.join(' '))
        assert.equal(rows.at(-1).work.completed, total)
    })
}

test('files of an archive count with their real size', async (t) => {
    const files = {
        'large.kicad_sch': sheet(600),
        'small.kicad_sch': sheet(60)
    }
    const archive = zipSync(
        Object.fromEntries(
            Object.entries(files).map(([name, text]) => [
                name,
                ENCODER.encode(text)
            ])
        )
    )
    const entries = [{ name: 'made.zip', data: archive }]
    const expected = ProjectLoader.load(entries)
    hastenClock(t)
    const { project, rows } = await load(entries)

    assert.deepEqual(project, expected)
    const done = rows.filter(({ document }) => !document)
    assert.deepEqual(
        done.map(({ detail, completed }) => [detail, completed]),
        [
            [undefined, 0],
            ['made/large.kicad_sch', 1],
            ['made/small.kicad_sch', 2]
        ]
    )
    const [, large, all] = done.map(({ work }) => work.completed)
    assert.ok(large > 0.8 * all && large < 0.95 * all, large / all + '')

    for (const { detail, document, completed } of rows) {
        if (!document) continue
        assert.equal(detail, project.documents[completed].source.fileName)
    }
})

test('what a viewer does with an early model is no part of the load', async (t) => {
    const other = entriesOf({ 'other.kicad_sch': sheet(20) })
    let isSeen = false
    hastenClock(t)
    const { rows } = await load(entriesOf({ 'sheet.kicad_sch': sheet(20) }), {
        firstDocument: {
            select: ([fileName]) => fileName,
            onNativeModel: () => {
                isSeen = true
                ProjectLoader.load(other)
            }
        }
    })
    const phases = rows
        .filter(({ document }) => document)
        .map(({ document }) => document.phase)

    assert.ok(isSeen)
    assert.equal(phases.lastIndexOf('decode') < phases.indexOf('adapt'), true)
    assert.equal(phases.lastIndexOf('adapt') < phases.indexOf('validate'), true)
})

test('a file that cannot be read counts as done', async () => {
    const { project, rows } = await load(
        entriesOf({
            'broken.kicad_sch': '(kicad_sch (version 20230121)',
            'whole.kicad_sch': sheet(5)
        })
    )
    const { work } = rows.at(-1)

    assert.equal(project.documents.length, 1)
    assert.equal(work.completed, work.total)
})

test('the rows stay as they were without the request', async () => {
    const entries = entriesOf({ 'sheet.kicad_sch': sheet(5) })
    const { rows } = await load(entries, { documentProgress: undefined })

    assert.equal(rows.length, 2)
    assert.ok(rows.every((row) => !('document' in row) && !('work' in row)))
})

test('a worker passes the steps of a document on', async () => {
    const original = globalThis.Worker
    KicadWorkerClient.dispose()
    globalThis.Worker = ToolkitLoopbackWorker.constructorFor(
        { Parser, ProjectLoader },
        { parse: 0, loadProject: 0 }
    )
    try {
        const entries = entriesOf({ 'sheet.kicad_sch': sheet(5) })
        const { project, rows } = await load(entries, { worker: true })
        const phases = rows
            .filter(({ document }) => document)
            .map(({ detail, document }) => [detail, document.phase])

        assert.equal(project.documents.length, 1)
        for (const phase of ['decode', 'adapt', 'validate']) {
            assert.ok(
                phases.some(
                    ([name, value]) =>
                        name === 'sheet.kicad_sch' && value === phase
                ),
                phase
            )
        }
        assert.equal(rows.at(-1).work.completed, rows.at(-1).work.total)
    } finally {
        KicadWorkerClient.dispose()
        if (original === undefined) delete globalThis.Worker
        else globalThis.Worker = original
    }
})
