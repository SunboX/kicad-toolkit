// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import {
    KicadExtensionResolver,
    KicadPlainSvgRenderer,
    KicadProjectDrawingSheet,
    KicadProjectLoader
} from '../src/extensions.mjs'
import { ProjectLoader } from '../src/project.mjs'
import { embeddedWorksheet } from './helpers/embeddedWorksheet.mjs'

const VIEW = { extensions: ['kicad.view-model'], worker: false }
const REFERENCE = 'kicad-embed://style.kicad_wks'

/** @param {string} [reference] Worksheet selection. @param {string[]} [roots] Explicit top-level files. @returns {string} Example project. */
function project(reference = REFERENCE, roots = []) {
    return JSON.stringify({
        schematic: {
            page_layout_descr_file: reference,
            top_level_sheets: roots.map((filename) => ({ filename }))
        },
        text_variables: { SITE: 'Zone 2' },
        sheets: [
            ['id-first', 'Main'],
            ['id-next', 'Secondary']
        ]
    })
}

/** @param {string} value Text drawn by the selected template. @returns {string} Example worksheet. */
function template(value) {
    return `(kicad_wks (version 20231118) (setup (linewidth 0.15)) (tbtext "${value}" (pos 15 7)))`
}

/** @param {string} [layout] Worksheet to embed. @param {string} [child] Relative path to the next page. @param {boolean} [isRoot] Root instance. @returns {string} Example schematic. */
function schematic(layout = '', child = '', isRoot = true) {
    const file = child
        ? `(sheet (at 4 5) (size 7 11)
        (uuid "id-next") (property "Sheetname" "Sub")
        (property "Sheetfile" "${child}"))`
        : ''
    return `(kicad_sch (version 20260306) (generator example)
        (uuid "${isRoot ? 'id-first' : 'id-child'}") (paper "A4") (lib_symbols)
        ${file}
        ${isRoot ? '(sheet_instances (path "/" (page "7")))' : ''}
        ${layout ? embeddedWorksheet('style.kicad_wks', layout) : ''}
    )`
}

/** @param {Record<string, string>} files Input files. @returns {object[]} Project entries. */
function entries(files) {
    return Object.entries(files).map(([name, data]) => ({ name, data }))
}

/** @param {Record<string, string>} files Input files. @returns {Uint8Array} ZIP bytes. */
function zip(files) {
    return zipSync(
        Object.fromEntries(
            entries(files).map(({ name, data }) => [name, strToU8(data)])
        )
    )
}

/** @param {object} result Project result. @param {string} path Requested file. @returns {object} Native drawing sheet. */
function sheet(result, path) {
    const document = result.documents.find(
        (item) => item.source.fileName === path
    )
    assert.ok(document, JSON.stringify(result.diagnostics))
    return KicadExtensionResolver.nativeModel(document).schematic.sheet
}

test('the project lists only safe root paths for an embedded drawing sheet', () => {
    const paths = KicadProjectDrawingSheet.embeddedRoots
    const input = project(REFERENCE, [
        'root.kicad_sch',
        'sub/main.kicad_sch',
        './root.kicad_sch',
        '../../escape.kicad_sch',
        'http://example.invalid/sheet.kicad_sch',
        'other.kicad_pcb'
    ])
    for (const data of [input, strToU8(input), strToU8(input).buffer]) {
        assert.deepEqual(paths(data, 'box/data.kicad_pro'), [
            'box/root.kicad_sch',
            'box/sub/main.kicad_sch'
        ])
    }
    assert.deepEqual(paths(project(), 'set/board.kicad_pro'), [
        'set/board.kicad_sch'
    ])
    for (const data of [
        'bad',
        project(''),
        project('art.kicad_wks'),
        project('kicad-embed://../unknown.kicad_wks')
    ]) {
        assert.deepEqual(paths(data, 'page.kicad_pro'), [])
    }
    assert.deepEqual(paths(project(), '/page.kicad_pro'), [])
    assert.equal(
        KicadProjectDrawingSheet.relativePath(project(), 'page.kicad_pro'),
        ''
    )
})

test('the viewer can open a child first and immediately see the embedded layout of its declared root', async () => {
    const data = zip({
        'project.kicad_pro': project(REFERENCE, ['book/start.kicad_sch']),
        'book/start.kicad_sch': schematic(template('Shared'), 'more.kicad_sch'),
        'book/more.kicad_sch': schematic(template('Wrong'), '', false),
        'style.kicad_wks': template('Loose')
    })
    for (const selected of [
        'set/book/more.kicad_sch',
        'set/book/start.kicad_sch'
    ]) {
        const viewed = []
        const result = await ProjectLoader.loadAsync(
            [{ name: 'set.zip', data }],
            {
                ...VIEW,
                decodeAssets: 'none',
                firstDocument: {
                    select: () => selected,
                    onNativeModel: (native, path) =>
                        viewed.push([
                            path,
                            native.schematic.sheet.worksheet?.texts[0]?.text
                        ])
                }
            }
        )
        assert.deepEqual(viewed, [[selected, 'Shared']])
        for (const name of ['more', 'start']) {
            const page = sheet(result, 'set/book/' + name + '.kicad_sch')
            assert.equal(page.worksheet.fileName, REFERENCE)
            assert.equal(page.worksheet.texts[0].text, 'Shared')
            assert.equal(page.projectFileName, 'set/project.kicad_pro')
        }
        assert.equal(result.statistics.failureCount, 0)
    }
})

test('two projects in a directory keep their own copies, even on nested children and reverse order', () => {
    const files = entries({
        'child/leaf.kicad_sch': schematic('', '', false),
        'one.kicad_pro': project(),
        'child/middle.kicad_sch': schematic('', 'leaf.kicad_sch', false),
        'one.kicad_sch': schematic(template('First'), 'child/middle.kicad_sch'),
        'two.kicad_sch': schematic(template('Second'), 'child/other.kicad_sch'),
        'child/other.kicad_sch': schematic('', '../two.kicad_sch', false),
        'two.kicad_pro': project(),
        'unrelated.kicad_sch': schematic()
    })
    for (const order of [files, [...files].reverse()]) {
        const result = ProjectLoader.load(order, VIEW)
        assert.equal(
            sheet(result, 'child/leaf.kicad_sch').worksheet.texts[0].text,
            'First'
        )
        assert.equal(
            sheet(result, 'child/other.kicad_sch').worksheet.texts[0].text,
            'Second'
        )
        assert.equal(sheet(result, 'unrelated.kicad_sch').worksheet, undefined)
    }
})

test('a top-level sheet beside the project stays within its own archive', () => {
    const data = zip({
        'common/child.kicad_sch': schematic('', '', false),
        'common/root.kicad_sch': schematic(
            template('Shared'),
            'child.kicad_sch'
        ),
        'project/device.kicad_pro': project(REFERENCE, [
            '../common/root.kicad_sch'
        ])
    })
    const outside = zip({
        'other.kicad_pro': project(REFERENCE, ['../set/common/root.kicad_sch']),
        'other.kicad_sch': schematic()
    })
    const result = ProjectLoader.load(
        [
            { name: 'set.zip', data },
            { name: 'other.zip', data: outside }
        ],
        VIEW
    )
    for (const name of ['root', 'child']) {
        const page = sheet(result, 'set/common/' + name + '.kicad_sch')
        assert.equal(page.worksheet.texts[0].text, 'Shared')
        assert.equal(page.projectFileName, 'set/project/device.kicad_pro')
    }
    assert.equal(sheet(result, 'other/other.kicad_sch').worksheet, undefined)
})

test('a renamed root is used only when it is unambiguous in its own project', () => {
    const result = ProjectLoader.load(
        entries({
            'a/project.kicad_pro': project(),
            'a/renamed.kicad_sch': schematic(template('One')),
            'b/project.kicad_pro': project(),
            'b/renamed.kicad_sch': schematic(template('Wrong')),
            'b/second.kicad_sch': schematic(template('Other')),
            'c/project.kicad_pro': project(),
            'c/renamed.kicad_sch': schematic(
                template('Main'),
                'child.kicad_sch'
            ),
            'c/child.kicad_sch': schematic('', '', false)
        }),
        VIEW
    )
    assert.equal(
        sheet(result, 'a/renamed.kicad_sch').worksheet.texts[0].text,
        'One'
    )
    assert.equal(sheet(result, 'b/second.kicad_sch').worksheet, undefined)
    assert.equal(
        sheet(result, 'c/child.kicad_sch').worksheet.texts[0].text,
        'Main'
    )
})

test('a missing or invalid embedded file never selects a loose or neighboring layout', () => {
    for (const root of [
        schematic(),
        schematic('(kicad_sch)'),
        schematic(template('Wrong')).replace(
            'style.kicad_wks',
            'other.kicad_wks'
        )
    ]) {
        const input = entries({
            'page.kicad_pro': project(),
            'page.kicad_sch': root,
            'style.kicad_wks': template('Loose'),
            'neighbor.kicad_sch': schematic(template('Wrong')),
            'neighbor.kicad_pro': project()
        })
        const result = ProjectLoader.load(input, VIEW)
        const page = sheet(result, 'page.kicad_sch')
        assert.equal(page.worksheet, undefined)
        assert.equal(page.titleBlockOn, true)
        assert.equal(page.projectFileName, 'page.kicad_pro')
        assert.ok(
            result.diagnostics.some(
                (item) =>
                    item.source === 'page.kicad_sch' &&
                    item.code === 'KICAD_DRAWING_SHEET_UNAVAILABLE'
            )
        )
    }
})

test('a schematic by itself and a project without a selection keep their default drawing sheet', () => {
    const file = {
        name: 'doc.kicad_sch',
        data: schematic(template('Unused'), 'absent.kicad_sch')
    }
    const single = ProjectLoader.load([file], VIEW)
    assert.equal(sheet(single, file.name).worksheet, undefined)
    const result = ProjectLoader.load(
        [file, { name: 'doc.kicad_pro', data: project('') }],
        VIEW
    )
    const page = sheet(result, file.name)
    assert.equal(page.worksheet, undefined)
    assert.equal(page.projectFileName, 'doc.kicad_pro')
    assert.equal(page.projectName, 'doc')
    assert.equal(page.projectParameters.SITE, 'Zone 2')
    assert.equal(page.titleBlock.sheetNumber, '7')
    assert.equal(page.titleBlock.sheetName, 'Main')
    assert.equal(page.titleBlock.sheetTotal, '2')
    assert.match(
        KicadPlainSvgRenderer.renderSchematic(
            KicadExtensionResolver.nativeModel(result.documents[0])
        ),
        /sheet-title-block/u
    )
})

test('a native project with an embedded empty layout hides frame and title', async () => {
    const result = await KicadProjectLoader.loadEntries([
        {
            name: 'art.zip',
            bytes: zip({
                's.kicad_pro': project(),
                's.kicad_sch': schematic('(kicad_wks (setup (linewidth 0.2)))')
            })
        }
    ])
    const page = result.rendererDocuments[0].schematic.sheet
    assert.equal(page.borderOn, false)
    assert.equal(page.titleBlockOn, false)
})
