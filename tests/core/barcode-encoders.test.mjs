// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { BarcodeOutline } from '../../src/core/barcode/BarcodeOutline.mjs'
import { DataMatrixEncoder } from '../../src/core/barcode/DataMatrixEncoder.mjs'
import { LinearBarcodeEncoder } from '../../src/core/barcode/LinearBarcodeEncoder.mjs'
import { MicroQrCodeEncoder } from '../../src/core/barcode/MicroQrCodeEncoder.mjs'
import { QrCodeEncoder } from '../../src/core/barcode/QrCodeEncoder.mjs'

const ENCODERS = {
    qr: (text, level) => QrCodeEncoder.encode(text, level),
    microqr: (text, level) => MicroQrCodeEncoder.encode(text, level),
    datamatrix: (text) => DataMatrixEncoder.encode(text),
    code39: (text) => [LinearBarcodeEncoder.code39(text)],
    code128: (text) => [LinearBarcodeEncoder.code128(text)]
}

/**
 * Codes that KiCad 10 drew for made-up texts: kind, level, text, modules in a
 * row, and the start of the SHA-1 of all rows, written as 0 and 1.
 */
const DRAWN_BY_KICAD = [
    ['qr', 'L', 'A', 21, '1eea6b6a1b0f'],
    ['qr', 'M', 'A', 21, 'fef3faf3f98f'],
    ['qr', 'Q', '1', 21, 'f942729d7f54'],
    ['qr', 'H', '1', 21, '0c48079d1906'],
    ['qr', 'L', '12345a', 21, '2b822ddf2b32'],
    ['qr', 'H', 'A1b2C3d4', 25, '3cb41ddc2cda'],
    ['qr', 'H', 'lower case text', 29, '532f8a6178d4'],
    ['qr', 'H', 'https://example.org/x?y=1', 33, 'fedea3f044ec'],
    ['microqr', 'L', '1', 11, '10eb99bc101e'],
    ['microqr', 'L', 'A', 13, '9d3dcf10cebe'],
    ['microqr', 'M', 'A', 13, '9a5f0339c43a'],
    ['microqr', 'L', '12345a', 15, 'ab0bfc293560'],
    ['microqr', 'Q', '12345a', 17, '03a1544f970b'],
    ['datamatrix', 'L', 'A', 10, 'fe3753fcbc81'],
    ['datamatrix', 'L', '0123456789', 12, '32a41acce292'],
    ['datamatrix', 'L', '{json:"v"}', 32, '055b073d4201'],
    ['datamatrix', 'L', 'http://a.de', 16, '83c17a2cae59'],
    ['datamatrix', 'L', 'MIX3d 12345678 text ABC', 20, 'ce8fa2de23ce'],
    ['datamatrix', 'L', 'https://example.org/x?y=1', 22, '69176b52e238'],
    ['code39', 'L', 'A12', 64, '267500ff6f66'],
    ['code39', 'L', 'HELLO WORLD', 168, '59c8edd38d72'],
    ['code128', 'L', '123', 68, '0586cd062e70'],
    ['code128', 'L', '12345a', 90, 'd2421556f2f2'],
    ['code128', 'L', '0123456789', 90, '80b465d1cf19'],
    ['code128', 'L', 'PN 4711-08/B', 167, '9b64d6ecb6a9'],
    ['code128', 'L', 'lower case text', 200, '769398614391']
]

/**
 * Turns a drawing of text into rows of modules.
 * @param {string[]} rows Rows, `#` for a dark module.
 * @returns {boolean[][]}
 */
const grid = (rows) =>
    rows.map((row) => [...row].map((module) => module === '#'))

/**
 * Computes the signed area of a loop.
 * @param {{ x: number, y: number }[]} loop Corners.
 * @returns {number}
 */
const areaOf = (loop) =>
    loop.reduce((sum, { x, y }, index) => {
        const next = loop[(index + 1) % loop.length]
        return sum + (x * next.y - next.x * y) / 2
    }, 0)

/** Verifies every kind of code against what KiCad draws. */
test('barcodes have the modules that KiCad draws', () => {
    for (const [kind, level, text, columns, digest] of DRAWN_BY_KICAD) {
        const rows = ENCODERS[kind](text, level)
        const name = [kind, level, text].join(' ')

        assert.equal(rows[0].length, columns, name)
        assert.equal(
            createHash('sha1')
                .update(
                    rows
                        .map((row) => row.map((on) => (on ? 1 : 0)).join(''))
                        .join('\n')
                )
                .digest('hex')
                .slice(0, digest.length),
            digest,
            name
        )
    }
})

/** Verifies that larger codes keep the blocks of their check words apart. */
test('long texts get larger codes', () => {
    const text = 'FAKE-0815/x '.repeat(20)

    for (const kind of ['qr', 'datamatrix']) {
        const rows = ENCODERS[kind](text, 'M')
        assert.ok(rows.length > 50, kind)
        assert.ok(
            rows.every((row) => row.length === rows.length),
            kind
        )
    }
})

/** Verifies texts that a kind of code has no room or no signs for. */
test('a text that does not fit gives no code', () => {
    assert.equal(ENCODERS.microqr('A text that is far too long', 'L'), null)
    assert.equal(ENCODERS.qr('x'.repeat(3000), 'H'), null)
    assert.equal(ENCODERS.datamatrix('x'.repeat(3000)), null)
})

/** Verifies outlines with a hole, and areas that touch at a corner only. */
test('the modules of a code become outlines with holes', () => {
    const lines = [0, 1, 2, 3, 4]
    const rows = grid(['### ', '# # ', '### ', '   #'])
    const areas = BarcodeOutline.areas(rows, lines, lines)

    assert.equal(areas.length, 2)
    const [[outline, hole, ...more], [module]] = areas
    assert.equal(more.length, 0)
    assert.equal(outline.length, 4)
    assert.equal(hole.length, 4)
    assert.equal(Math.abs(areaOf(outline)), 9)
    assert.equal(Math.abs(areaOf(hole)), 1)
    assert.equal(Math.abs(areaOf(module)), 1)
    // A hole runs the other way than its outline.
    assert.ok(areaOf(outline) * areaOf(hole) < 0)
})
