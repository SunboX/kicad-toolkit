// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadEmbeddedWorksheet } from '../../src/core/kicad/KicadEmbeddedWorksheet.mjs'
import { KicadSchematicGraphicParser } from '../../src/core/kicad/KicadSchematicGraphicParser.mjs'
import { SExpressionParser } from '../../src/core/kicad/SExpressionParser.mjs'
import { embeddedWorksheet } from '../helpers/embeddedWorksheet.mjs'

const name = 'Blatt ü.kicad_wks'
const reference = 'kicad-embed://' + name
const source =
    '(kicad_wks (version 20231118) (generator "pl_editor") ' +
    '(tbtext "TEST SHEET" (pos 5 10 ltcorner)) (tbtext "TEST SHEET" (pos 5 15 ltcorner)))'
const embedded = embeddedWorksheet(name, source)

/** Reads an in-memory schematic with an explicit project drawing sheet. */
function read(files, link = reference) {
    const root = SExpressionParser.parse('(kicad_sch ' + files + ')')
    return KicadEmbeddedWorksheet.read(root, link)
}

test('reads a compressed multiline sheet with a native KiCad 10 checksum', () => {
    // Compressed version of the synthetic worksheet above. KiCad's native save
    // produced the checksum for the same uncompressed bytes.
    const files = `(embedded_files
        (file (name "unused.ttf") (type font) (data |bad|))
        (file (name "${name}") (type worksheet)
            (data |KLUv/SCK/QIAAgYVGXDHbUN2CVO+h9fgB6AVl/pCCEyUe1f9zxdZJCvjTZr5QS/etsGfSklgXBlJ
                    3fugPWh8Hm8vRQ+mufM2wsqUgM8AQghAHOJsV2Mt4NtiOBQkWQsGAgDAEK81ygw=|)
            (checksum "D5844F3BF9299D275E33D8DA3DE5C10D")))`
    assert.deepEqual(read(files), new TextEncoder().encode(source))
    assert.equal(read(files.replace('D584', 'A584')), null)
})

test('accepts SHA-256 and keeps the original worksheet bytes', () => {
    assert.deepEqual(read(embedded), new TextEncoder().encode(source))
    const text = '(kicad_wks (tbtext "Ä" (pos 5 10 ltcorner)))'
    assert.deepEqual(
        read(embeddedWorksheet(name, text)),
        new TextEncoder().encode(text)
    )
})

test('keeps file names and all encoded chunks including numeric-looking atoms', () => {
    const root = SExpressionParser.parse(`(kicad_sch (embedded_files
        (file (name "a.ttf") (type font) (data |KLUv 0001 +000 0x11 1e03|))
        (file "b.ttf" (data "Zm9udA=="))))`)
    assert.deepEqual(KicadSchematicGraphicParser.parse(root).embeddedFiles, [
        { name: 'a.ttf', data: 'KLUv0001+0000x111e03' },
        { name: 'b.ttf', data: 'Zm9udA==' }
    ])
})

test('requires a unique root worksheet and an exact embedded reference', () => {
    for (const link of [
        name,
        'file://' + name,
        'kicad-embed://../' + name,
        'kicad-embed://other.kicad_wks',
        'kicad-embed://book.pdf'
    ]) {
        assert.equal(read(embedded, link), null)
    }
    const file = embedded.slice('(embedded_files '.length, -1)
    for (const files of [
        '(symbol ' + embedded + ')',
        embedded + embedded,
        '(embedded_files ' + file + file + ')',
        embedded.replace('(type worksheet)', '(type font)'),
        embedded.replace('(type worksheet)', '(type worksheet) (data |bad|)')
    ])
        assert.equal(read(files), null)
})

test('rejects invalid checksums, missing delimiters and damaged Base64', () => {
    for (const files of [
        embedded.replace(/\(checksum "[^"]+"\)/, ''),
        embedded.replace(/"\w{64}"/, '"' + '0'.repeat(64) + '"'),
        embedded.replace('|)', ')'),
        embedded.replace('KLUv', 'K!Uv'),
        embedded.replace('KLUv', 'AAAA')
    ])
        assert.equal(read(files), null)
})

test('rejects truncated, concatenated and over-limit Zstandard frames', () => {
    const payload = embedded.match(/\|([^|]*)\|/)[1]
    const frame = Buffer.from(payload, 'base64')
    const oversized = Buffer.from(frame)
    oversized.writeUInt32LE(8 * 1024 * 1024 + 1, 5)
    const window = Buffer.concat([
        frame.subarray(0, 4),
        Buffer.from([0x80, 0x70]),
        frame.subarray(5)
    ])
    const short = Buffer.from(frame)
    short.writeUInt32LE(10, 5)
    for (const bytes of [
        frame.subarray(0, -1),
        Buffer.concat([frame, frame]),
        oversized,
        window,
        short
    ]) {
        assert.equal(
            read(embedded.replace(payload, bytes.toString('base64'))),
            null
        )
    }
})
