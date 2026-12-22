// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import {
    CircuitJsonKicadProjectExporter,
    KicadParser
} from '../../src/legacy-parser.mjs'

const LABELS = ['-1', '1', '+1', '01', '1E2', '1.10', '0', '+', '-', 'A1', 'a1']

/**
 * Reads a made-up board with one part, whose pads are each on a net of their own.
 * @param {string[]} labels Pad numbers as they stand in the file, with or without quotes.
 * @returns {object[]} CircuitJSON rows.
 */
function rowsOf(labels) {
    const nets = labels.map((_, index) => `(net ${index + 1} "N${index}")`)
    const pads = labels.map(
        (label, index) =>
            `(pad ${label} smd rect (at ${index * 2} 0) (size 1 1) (layers F.Cu F.Paste F.Mask) ${nets[index]})`
    )
    const source = `(kicad_pcb (version 20171130) (host pcbnew made)
        (layers (0 F.Cu signal) (31 B.Cu signal))
        (net 0 "") ${nets.join(' ')}
        (module made:part (layer F.Cu) (at 10 10)
            (fp_text reference U1 (at 0 0) (layer F.SilkS))
            ${pads.join('\n')}))`
    const { buffer } = new TextEncoder().encode(source)
    return [...KicadParser.parseArrayBuffer('made.kicad_pcb', buffer)]
}

/**
 * Exports rows to KiCad and reads the pad numbers of the board with their nets.
 * @param {object[]} rows CircuitJSON rows.
 * @returns {string[]} Number and net of each pad.
 */
function padsOf(rows) {
    const { entries } = CircuitJsonKicadProjectExporter.export(rows, {
        projectName: 'made'
    })
    const { bytes } = entries.find(({ path }) => path.endsWith('.kicad_pcb'))
    const board = new TextDecoder().decode(bytes)
    return [
        ...board.matchAll(/\(pad "?([^\s"]*)"? [^\n]*\(net \d+ "([^"]*)"\)/gu)
    ].map(([, number, net]) => number + ' on ' + net)
}

const expected = LABELS.map((label, index) => `${label} on N${index}`)

test('pads keep numbers that look alike on the way through CircuitJSON', () => {
    const quoted = LABELS.map((label) => JSON.stringify(label))

    assert.deepEqual(padsOf(rowsOf(quoted)), expected)
})

test('pads of early files keep numbers that have no quotes', () => {
    assert.deepEqual(padsOf(rowsOf(LABELS)), expected)
})

test('each pad number of a part has a source port of its own', () => {
    const rows = rowsOf([...LABELS, 'A1'])
    const ports = rows.filter(({ type }) => type === 'source_port')
    const ids = ports.map((port) => port.source_port_id)

    assert.equal(new Set(ids).size, LABELS.length)
    assert.equal(ids.at(-1), ids[LABELS.indexOf('A1')])
})

test('only labels that a number gives back are numeric pin numbers', () => {
    const labels = [...LABELS, '1.5', '1.2.3', '12345678901234567890']
    const numbers = rowsOf(labels)
        .filter(({ type }) => type === 'source_port')
        .map((port) => port.pin_number)

    assert.deepEqual(
        numbers,
        labels.map((label) => ({ 1: 1, 0: 0, 1.5: 1.5 })[label])
    )
})
