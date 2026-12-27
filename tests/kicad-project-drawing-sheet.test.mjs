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

const VIEW = { extensions: ['kicad.view-model'], worker: false }
const SCHEMATIC =
    '(kicad_sch (version 20230121) (generator example) (uuid root) (paper "A3") (lib_symbols) (sheet_instances (path "/" (page "2"))))'
const EMPTY =
    '(kicad_wks (version 20231118) (generator example) (setup (left_margin 3)))'
const CUSTOM =
    '(page_layout (setup (linewidth 0.17)) (line (start 5 3 ltcorner) (end 40 3 ltcorner)) (tbtext "REF" (pos 12 4)))'

/** @param {unknown} layout Path selected in the project. @returns {string} A project. */
function project(layout) {
    return JSON.stringify({
        schematic: { page_layout_descr_file: layout },
        pcbnew: { page_layout_descr_file: 'board.kicad_wks' }
    })
}

/** @param {Record<string, string>} files Files by path. @returns {Uint8Array} Project ZIP bytes. */
function zip(files) {
    return zipSync(
        Object.fromEntries(
            Object.entries(files).map(([name, data]) => [name, strToU8(data)])
        )
    )
}

/** @param {object} result Project result. @param {string} fileName Sheet name. @returns {object} Native schematic. */
function native(result, fileName) {
    const doc = result.documents.find(
        (item) => item.source.fileName === fileName
    )
    assert.ok(doc, JSON.stringify(result.diagnostics))
    return KicadExtensionResolver.nativeModel(doc)
}

/** @param {Record<string, string>} files Files by path. @returns {object} Loaded project. */
function load(files) {
    return ProjectLoader.load(
        Object.entries(files).map(([name, data]) => ({ name, data })),
        VIEW
    )
}

test('the project lists only a safe drawing sheet path within the selected files', () => {
    const source = project('${KIPRJMOD}\\art\\.\\Blue Print.kicad_wks')
    const bytes = strToU8(source)
    const padded = new Uint8Array(bytes.length + 4)
    padded.set(bytes, 2)
    for (const data of [
        source,
        bytes.buffer,
        padded.subarray(2, bytes.length + 2)
    ]) {
        assert.equal(
            KicadProjectDrawingSheet.relativePath(data, 'sets/red.kicad_pro'),
            'sets/art/Blue Print.kicad_wks'
        )
    }
    assert.equal(
        KicadProjectDrawingSheet.relativePath(
            project('../styles/art.kicad_wks'),
            'a/s.kicad_pro'
        ),
        'styles/art.kicad_wks'
    )
    assert.equal(KicadProjectDrawingSheet.relativePath('not JSON'), '')
    for (const value of [
        null,
        [],
        {},
        '',
        '../a.kicad_wks',
        'a.kicad_sch',
        '/art.kicad_wks',
        'https://other.invalid/a.kicad_wks',
        '\\\\other\\a.kicad_wks',
        'C:\\a.kicad_wks',
        '${UNKNOWN}/a.kicad_wks',
        '%2e%2e/a.kicad_wks',
        'a?file=b.kicad_wks',
        'a\0b.kicad_wks'
    ]) {
        assert.equal(KicadProjectDrawingSheet.relativePath(project(value)), '')
    }
})

test('the first sheet in a ZIP already has its project layout, even before later files open', async () => {
    const files = {
        'set/sheets/part.kicad_sch': SCHEMATIC,
        'set/panel.kicad_pro': JSON.stringify({
            text_variables: { TEAM: 'Alpha' },
            sheets: [
                ['root', 'Main'],
                ['child', 'Part']
            ],
            schematic: { page_layout_descr_file: '../layouts/main.kicad_wks' }
        }),
        'set/panel.kicad_sch': SCHEMATIC.replace(
            '(sheet_instances',
            '(sheet (at 9 4) (size 5 5) (uuid child) (property "Sheetname" "Part") (property "Sheetfile" "absent.kicad_sch")) (sheet_instances'
        ),
        'layouts/main.kicad_wks': CUSTOM,
        'set/main.kicad_wks': EMPTY
    }
    const selected = 'pack/set/sheets/part.kicad_sch'
    const shown = []
    const result = await ProjectLoader.loadAsync(
        [{ name: 'pack.zip', data: zip(files) }],
        {
            ...VIEW,
            decodeAssets: 'none',
            firstDocument: {
                select: () => selected,
                onNativeModel: (document) =>
                    shown.push(document.schematic.sheet.worksheet?.fileName)
            }
        }
    )
    assert.deepEqual(shown, ['pack/layouts/main.kicad_wks'])
    assert.equal(result.statistics.failureCount, 0)
    for (const file of [selected, 'pack/set/panel.kicad_sch']) {
        const document = native(result, file)
        const { sheet } = document.schematic
        assert.equal(sheet.worksheet.fileName, 'pack/layouts/main.kicad_wks')
        assert.equal(sheet.worksheet.lines.length, 1)
        assert.equal(sheet.worksheet.texts[0].text, 'REF')
        assert.equal(sheet.projectName, 'panel')
        assert.deepEqual(sheet.projectParameters, { TEAM: 'Alpha' })
        assert.equal(sheet.titleBlock.sheetTotal, '2')
        assert.equal(sheet.titleBlock.sheetNumber, '2')
        assert.equal(sheet.titleBlock.sheetName, 'Main')
        assert.match(
            KicadPlainSvgRenderer.renderSchematic(document),
            /class="schematic-worksheet"/u
        )
    }
})

test('an empty worksheet hides frame and title while a missing selection keeps the standard', () => {
    const files = {
        'top.kicad_sch': SCHEMATIC,
        'book.kicad_pro': project('forms/lite.kicad_wks'),
        'forms/lite.kicad_wks': EMPTY,
        'board.kicad_wks': CUSTOM
    }
    const doc = native(load(files), 'top.kicad_sch')
    assert.equal(doc.schematic.sheet.titleBlockOn, false)
    assert.equal(doc.schematic.sheet.borderOn, false)
    assert.equal(doc.schematic.sheet.worksheet.summary.itemCount, 0)
    assert.doesNotMatch(
        KicadPlainSvgRenderer.renderSchematic(doc),
        /sheet-title-block|sheet-frame"|schematic-worksheet/u
    )
    for (const config of [project(''), project(null), 'broken', '{}']) {
        const result = load({ ...files, 'book.kicad_pro': config })
        const standalone = native(result, 'top.kicad_sch')
        assert.equal(standalone.schematic.sheet.worksheet, undefined)
        assert.match(
            KicadPlainSvgRenderer.renderSchematic(standalone),
            /sheet-title-block/u
        )
        assert.ok(
            !result.diagnostics.some(
                (entry) => entry.code === 'KICAD_DRAWING_SHEET_UNAVAILABLE'
            )
        )
    }
})

test('a placeholder line is empty only when both endpoint anchors agree', () => {
    for (const [corner, expected] of [
        ['', false],
        ['rbcorner', false],
        ['ltcorner', true]
    ]) {
        const result = load({
            'paper.kicad_sch': SCHEMATIC,
            'paper.kicad_pro': project('forms/example.kicad_wks'),
            'forms/example.kicad_wks': `(kicad_wks (line (start 4 2) (end 4 2 ${corner})))`
        })
        const { sheet } = native(result, 'paper.kicad_sch').schematic
        assert.equal(sheet.borderOn, expected)
        assert.equal(sheet.titleBlockOn, expected)
    }
})

test('missing and invalid referenced layouts leave a usable schematic with a warning', () => {
    for (const extra of [
        {},
        { 'a.kicad_wks': '(kicad_wks (line)' },
        { 'a.kicad_wks': '(kicad_sch)' }
    ]) {
        const result = load({
            'page.kicad_sch': SCHEMATIC,
            'page.kicad_pro': project('a.kicad_wks'),
            'other/a.kicad_wks': EMPTY,
            ...extra
        })
        const { sheet } = native(result, 'page.kicad_sch').schematic
        assert.equal(sheet.worksheet, undefined)
        assert.equal(sheet.borderOn, true)
        assert.equal(sheet.titleBlockOn, true)
        assert.ok(
            result.diagnostics.some(
                (entry) =>
                    entry.code === 'KICAD_DRAWING_SHEET_UNAVAILABLE' &&
                    entry.source === 'page.kicad_sch'
            )
        )
    }
})

test('sibling and nested projects own their own pages without a basename fallback', () => {
    const result = load({
        'alpha.kicad_pro': project('one.kicad_wks'),
        'beta.kicad_pro': JSON.stringify({
            schematic: {
                page_layout_descr_file: 'two.kicad_wks',
                top_level_sheets: [{ filename: 'extra.kicad_sch' }]
            }
        }),
        'alpha.kicad_sch': SCHEMATIC,
        'beta.kicad_sch': SCHEMATIC,
        'extra.kicad_sch': SCHEMATIC,
        'unknown.kicad_sch': SCHEMATIC,
        'child/module.kicad_pro': project('./one.kicad_wks'),
        'child/sheets/beta.kicad_sch': SCHEMATIC,
        'child/one.kicad_wks': CUSTOM,
        'one.kicad_wks': EMPTY,
        'two.kicad_wks': CUSTOM
    })
    for (const [file, name] of [
        ['alpha.kicad_sch', 'one.kicad_wks'],
        ['beta.kicad_sch', 'two.kicad_wks'],
        ['extra.kicad_sch', 'two.kicad_wks'],
        ['unknown.kicad_sch', undefined],
        ['child/sheets/beta.kicad_sch', 'child/one.kicad_wks']
    ]) {
        assert.equal(
            native(result, file).schematic.sheet.worksheet?.fileName,
            name
        )
    }
})

test('a project reference cannot escape the archive that contains it', () => {
    const data = zip({
        'unit.kicad_pro': project('../outside.kicad_wks'),
        'unit.kicad_sch': SCHEMATIC
    })
    const result = ProjectLoader.load(
        [
            { name: 'outside.kicad_wks', data: EMPTY },
            { name: 'unit.zip', data }
        ],
        VIEW
    )
    const sheet = native(result, 'unit/unit.kicad_sch').schematic.sheet
    assert.equal(sheet.worksheet, undefined)
    assert.equal(sheet.titleBlockOn, true)
})

test('a standalone sheet inside an archive does not inherit an outside project', () => {
    const data = zip({ 'art/paper.kicad_sch': SCHEMATIC })
    const result = ProjectLoader.load(
        [
            { name: 'outside.kicad_pro', data: project('form.kicad_wks') },
            { name: 'form.kicad_wks', data: EMPTY },
            { name: 'files.zip', data }
        ],
        VIEW
    )
    const sheet = native(result, 'files/art/paper.kicad_sch').schematic.sheet
    assert.equal(sheet.worksheet, undefined)
    assert.equal(sheet.borderOn, true)
    assert.equal(sheet.titleBlockOn, true)
})

test('the native project loader also resolves a selected empty sheet', async () => {
    const result = await KicadProjectLoader.loadEntries([
        {
            name: 'set.zip',
            bytes: zip({
                'a.kicad_sch': SCHEMATIC,
                'a.kicad_pro': project('layout.kicad_wks'),
                'layout.kicad_wks': EMPTY
            })
        }
    ])
    const sheet = result.rendererDocuments[0].schematic.sheet
    assert.equal(sheet.borderOn, false)
    assert.equal(sheet.titleBlockOn, false)
})

test('a relocated external template can be supplied with a project without reading host paths', () => {
    for (const setting of [
        '/home/author/forms/frame.kicad_wks',
        'D:\\forms\\frame.kicad_wks',
        '\\\\server\\forms\\frame.kicad_wks',
        '~/forms/frame.kicad_wks',
        '${KICAD10_TEMPLATE_DIR}/frame.kicad_wks',
        '${DRAWING_HOME}/forms/frame.kicad_wks',
        '../forms/frame.kicad_wks',
        'forms/frame.kicad_wks'
    ]) {
        const result = load({
            'page.kicad_sch': SCHEMATIC,
            'page.kicad_pro': project(setting),
            'frame.kicad_wks': CUSTOM
        })
        assert.equal(
            native(result, 'page.kicad_sch').schematic.sheet.worksheet
                ?.fileName,
            'frame.kicad_wks',
            setting
        )
    }
})

test('relocated templates in one archive keep their paths and never escape their project', () => {
    const common = {
        'p/page.kicad_sch': SCHEMATIC,
        'p/page.kicad_pro': project('${KICAD10_TEMPLATE_DIR}/frame.kicad_wks'),
        'p/other/unit.kicad_pro': project('frame.kicad_wks'),
        'p/other/frame.kicad_wks': EMPTY,
        'q/frame.kicad_wks': EMPTY
    }
    for (const [extra, expected] of [
        [{}, undefined],
        [{ 'p/forms/frame.kicad_wks': CUSTOM }, 'set/p/forms/frame.kicad_wks'],
        [
            {
                'p/forms/frame.kicad_wks': CUSTOM,
                'p/more/frame.kicad_wks': EMPTY
            },
            undefined
        ]
    ]) {
        const result = ProjectLoader.load(
            [{ name: 'set.zip', data: zip({ ...common, ...extra }) }],
            VIEW
        )
        assert.equal(
            native(result, 'set/p/page.kicad_sch').schematic.sheet.worksheet
                ?.fileName,
            expected
        )
    }
})

test('a similarly named file cannot impersonate an embedded template or a network location', () => {
    for (const setting of [
        'kicad-embed://frame.kicad_wks',
        'https://host.invalid/frame.kicad_wks',
        'file:///home/frame.kicad_wks',
        '%2e%2e/frame.kicad_wks'
    ]) {
        const result = load({
            'a.kicad_sch': SCHEMATIC,
            'a.kicad_pro': project(setting),
            'frame.kicad_wks': CUSTOM
        })
        assert.equal(
            native(result, 'a.kicad_sch').schematic.sheet.worksheet,
            undefined
        )
    }
})
