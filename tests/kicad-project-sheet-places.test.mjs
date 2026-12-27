// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadExtensionResolver,
    KicadPlainSvgRenderer
} from '../src/extensions.mjs'
import { ProjectLoader } from '../src/project.mjs'

const VIEW = { extensions: ['kicad.view-model'], worker: false }

/**
 * Writes a sheet symbol.
 * @param {string} id Identifier of the sheet.
 * @param {string} name Stored name.
 * @param {string} file File the sheet shows.
 * @param {Record<string, string>} [pages] Page by the path of the parent.
 * @param {string} [at] Place on the parent.
 * @returns {string}
 */
function sheet(id, name, file, pages = {}, at = '10 10') {
    const paths = Object.entries(pages)
        .map(([path, page]) => `(path "${path}" (page "${page}"))`)
        .join('')
    return `(sheet (at ${at}) (size 20 10) (uuid "${id}")
        (property "Sheetname" "${name}") (property "Sheetfile" "${file}")
        ${paths ? `(instances (project "book" ${paths}))` : ''})`
}

/**
 * Writes a schematic.
 * @param {string} id Identifier of the file.
 * @param {string[]} [sheets] Its sheet symbols.
 * @param {Record<string, string>} [pages] Pages stated by the file itself.
 * @param {number} [version] Version of the file format.
 * @returns {string}
 */
function schematic(id, sheets = [], pages = {}, version = 20250114) {
    const paths = Object.entries(pages)
        .map(([path, page]) => `(path "${path}" (page "${page}"))`)
        .join('')
    return `(kicad_sch (version ${version}) (generator example) (uuid "${id}")
        (paper "A4") (title_block (title "(sheet \\"x\\")"))
        (lib_symbols) ${sheets.join('\n')}
        ${paths ? `(sheet_instances ${paths})` : ''})`
}

/**
 * Loads a project and lists what the title block of every file states.
 * @param {Record<string, string>} files Schematics by path.
 * @param {object} [project] Content of the project file.
 * @returns {Record<string, string>} Page, count, path and name by file.
 */
function places(files, project = {}) {
    const entries = [
        ...Object.entries(files),
        ['book.kicad_pro', JSON.stringify(project)]
    ].map(([name, data]) => ({ name, data }))
    const results = [entries, [...entries].reverse()].map((list) => {
        const { documents } = ProjectLoader.load(list, VIEW)
        return Object.fromEntries(
            documents
                .map((document) => {
                    const { titleBlock } =
                        KicadExtensionResolver.nativeModel(document).schematic
                            .sheet
                    return [
                        document.source.fileName,
                        `${titleBlock.sheetNumber}/${titleBlock.sheetTotal} ${titleBlock.sheetPath} ${titleBlock.sheetName || '-'}`
                    ]
                })
                .sort(([a], [b]) => (a < b ? -1 : 1))
        )
    })
    // The order in which the files are read must not matter.
    assert.deepEqual(results[1], results[0])
    return results[0]
}

test('every sheet of a project states its own page, path and name', () => {
    const files = {
        'book.kicad_sch': schematic(
            'top',
            [
                sheet('s-a', 'Power', 'parts/a.kicad_sch', { '/top': '3' }),
                sheet('s-b', 'In{slash}Out', 'b.kicad_sch', {
                    '/another': '8',
                    '/top': '2'
                })
            ],
            { '/': '1' }
        ),
        'parts/a.kicad_sch': schematic('a', [
            sheet('s-c', 'Fine', '../c.kicad_sch', { '/top/s-a': '7a' })
        ]),
        // This file was the root of a project of its own before.
        'b.kicad_sch': schematic('b', [], { '/': '5' }),
        'c.kicad_sch': schematic('c')
    }
    for (const project of [
        {},
        { sheets: [['top', '']] },
        { sheets: [['stale', 'Old']] }
    ]) {
        assert.deepEqual(places(files, project), {
            'b.kicad_sch': '2/4 /In/Out/ In/Out',
            'book.kicad_sch': '1/4 / -',
            'c.kicad_sch': '7a/4 /Power/Fine/ Fine',
            'parts/a.kicad_sch': '3/4 /Power/ Power'
        })
    }
})

test('a root sheet with a name in the project keeps the path of a root', () => {
    const files = {
        'book.kicad_sch': schematic('top', [], { '/': '1' }),
        'lone.kicad_sch': schematic('lone')
    }
    const project = { sheets: [['top', 'Root']] }
    assert.equal(places(files, project)['book.kicad_sch'], '1/1 / Root')
    const { documents } = ProjectLoader.load(
        [
            { name: 'book.kicad_sch', data: files['book.kicad_sch'] },
            { name: 'book.kicad_pro', data: JSON.stringify(project) }
        ],
        VIEW
    )
    assert.match(
        KicadPlainSvgRenderer.renderSchematic(
            KicadExtensionResolver.nativeModel(documents[0])
        ),
        /aria-label="Sheet: \/"/u
    )
})

test('the drawing shows the path of a sheet below others', () => {
    const { documents } = ProjectLoader.load(
        [
            {
                name: 'book.kicad_sch',
                data: schematic('top', [
                    sheet('s-a', 'Power', 'a.kicad_sch', { '/top': '4' })
                ])
            },
            { name: 'a.kicad_sch', data: schematic('a') },
            { name: 'book.kicad_pro', data: '{}' }
        ],
        VIEW
    )
    const model = KicadExtensionResolver.nativeModel(
        documents.find(({ source }) => source.fileName === 'a.kicad_sch')
    )
    const markup = KicadPlainSvgRenderer.renderSchematic(model)
    assert.match(markup, /aria-label="Sheet: \/Power\/"/u)
    assert.match(markup, /aria-label="Id: 4\/2"/u)
})

test('an old root states the pages of all sheets in each way of writing their paths', () => {
    for (const [version, prefix, end] of [
        [20201015, '', '/'],
        [20211123, '', ''],
        [20221018, '/top', '']
    ]) {
        const files = {
            'book.kicad_sch': schematic(
                'top',
                [
                    sheet('s-a', 'Power', 'a.kicad_sch').replace(
                        'Sheetname',
                        'Sheet name'
                    ),
                    sheet('s-b', 'Drive', 'b.kicad_sch', {}, '40 10')
                ],
                {
                    '/': '1',
                    [prefix + '/s-a' + end]: '4',
                    [prefix + '/s-b' + end]: '2',
                    [prefix + '/s-a/s-c' + end]: '3'
                },
                version
            ),
            'a.kicad_sch': schematic(
                'a',
                [sheet('s-c', 'Fine', 'c.kicad_sch')],
                {},
                version
            ),
            'b.kicad_sch': schematic('b', [], {}, version),
            'c.kicad_sch': schematic('c', [], {}, version)
        }
        assert.deepEqual(places(files), {
            'a.kicad_sch': '4/4 /Power/ Power',
            'b.kicad_sch': '2/4 /Drive/ Drive',
            'book.kicad_sch': '1/4 / -',
            'c.kicad_sch': '3/4 /Power/Fine/ Fine'
        })
    }
})

test('sheets without a page follow the numbered ones from left to right', () => {
    const child = (id, page, at) =>
        sheet(
            's-' + id,
            id.toUpperCase(),
            id + '.kicad_sch',
            page === null ? {} : { '/top': page },
            at
        )
    const files = {
        'book.kicad_sch': schematic(
            'top',
            [
                child('a', null, '90 10'),
                child('b', '7', '10 10'),
                child('c', null, '30 40'),
                child('d', null, '30 20'),
                child('e', '', '60 10'),
                child('f', '1 2', '70 10')
            ],
            { '/': '1' }
        ),
        ...Object.fromEntries(
            [...'abcdef'].map((id) => [id + '.kicad_sch', schematic(id)])
        )
    }
    const pages = Object.values(places(files)).map((text) => text.split('/')[0])
    // a, b, the root, c, d, e and f
    assert.deepEqual(pages, ['6', '7', '1', '5', '4', '#', '12'])
})

test('a file used by several sheets shows the one with the lowest page', () => {
    const files = {
        'book.kicad_sch': schematic(
            'top',
            [
                sheet('s-l', 'Left', 'a.kicad_sch', { '/top': '4' }),
                sheet('s-r', 'Right', 'a.kicad_sch', { '/top': '2' }, '50 10')
            ],
            { '/': '1' }
        ),
        'a.kicad_sch': schematic('a', [
            sheet('s-c', 'Fine', 'c.kicad_sch', {
                '/top/s-l': '5',
                '/top/s-r': '3'
            })
        ]),
        'c.kicad_sch': schematic('c')
    }
    assert.deepEqual(places(files), {
        'a.kicad_sch': '2/5 /Right/ Right',
        'book.kicad_sch': '1/5 / -',
        'c.kicad_sch': '3/5 /Right/Fine/ Fine'
    })
})

test('missing files, loops and several top-level sheets still give a count', () => {
    const missing = {
        'book.kicad_sch': schematic(
            'top',
            [
                sheet('s-g', 'Gone', 'gone.kicad_sch', { '/top': '2' }),
                sheet('s-b', 'Here', 'b.kicad_sch', { '/top': '9' })
            ],
            { '/': '6' }
        ),
        'b.kicad_sch': schematic('b', [
            // KiCad opens no sheet within itself.
            sheet('s-x', 'Loop', 'book.kicad_sch', { '/top/s-b': '10' })
        ])
    }
    assert.deepEqual(places(missing), {
        'b.kicad_sch': '9/4 /Here/ Here',
        'book.kicad_sch': '6/4 / -'
    })
    // Only the project knows what lies below the missing file.
    const sheets = Array.from({ length: 7 }, (_, index) => ['id' + index, ''])
    assert.equal(places(missing, { sheets })['b.kicad_sch'], '9/7 /Here/ Here')

    const several = {
        'one.kicad_sch': schematic(
            'one',
            [sheet('s-a', 'Power', 'a.kicad_sch', { '/one': '2' })],
            { '/': '1' }
        ),
        'two.kicad_sch': schematic(
            'two',
            [sheet('s-b', 'Drive', 'b.kicad_sch', { '/two': '4' })],
            { '/': '3' }
        ),
        'a.kicad_sch': schematic('a'),
        'b.kicad_sch': schematic('b')
    }
    const project = {
        sheets: [
            ['one', 'Main'],
            ['two', 'Second']
        ],
        schematic: {
            top_level_sheets: [
                { filename: 'one.kicad_sch' },
                { filename: 'two.kicad_sch' }
            ]
        }
    }
    assert.deepEqual(places(several, project), {
        'a.kicad_sch': '2/4 /Power/ Power',
        'b.kicad_sch': '4/4 /Drive/ Drive',
        'one.kicad_sch': '1/4 / Main',
        'two.kicad_sch': '3/4 / Second'
    })
})

test('a file that contains itself through many sheets ends in time', () => {
    const files = { 'book.kicad_sch': '' }
    // Twenty levels with two sheets each would be a million sheets.
    for (let level = 0; level < 20; level += 1) {
        const next = 'l' + (level + 1) + '.kicad_sch'
        files[level ? 'l' + level + '.kicad_sch' : 'book.kicad_sch'] =
            schematic('u' + level, [
                sheet('x' + level, 'X', next),
                sheet('y' + level, 'Y', next, {}, '50 10')
            ])
    }
    files['l20.kicad_sch'] = schematic('u20')
    const started = performance.now()
    const all = places(files)
    assert.equal(all['book.kicad_sch'], '1/10000 / -')
    assert.match(all['l3.kicad_sch'], /^4\/10000 \/X\/X\/X\/ X$/u)
    assert.ok(performance.now() - started < 5000)
})
