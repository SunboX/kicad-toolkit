// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

/** Until this file version the root schematic held the pages of all sheets. */
const SHEETS_HOLD_PAGES = 20221110

/** A file used by many sheets repeats all sheets below it. No drawing needs more. */
const MAXIMUM_SHEETS = 10000

/** Characters KiCad writes as a name in braces within names of sheets. */
const ESCAPED = Object.freeze({
    slash: '/',
    backslash: '\\',
    lt: '<',
    gt: '>',
    colon: ':',
    dblquote: '"',
    quote: "'",
    space: ' ',
    tab: '\t',
    return: '\n',
    brace: '{',
    bar: '|',
    comma: ',',
    dollar: '$'
})

/** Numbers the sheets of a project and names their paths, as KiCad does. */
export class KicadSheetHierarchy {
    #sheets = []
    #complete = true

    /**
     * Follows the sheets from the top-level schematics down.
     * @param {string[]} roots Paths of the top-level schematics.
     * @param {(path: string) => Array | null} header Reads the root-level
     * nodes `version`, `uuid`, `sheet` and `sheet_instances` of a schematic.
     * @param {(parent: string, reference: string) => string} resolve Path of
     * the file a sheet names, or an empty string for none in the project.
     */
    constructor(roots, header, resolve) {
        for (const path of roots) {
            const root = header(path)
            if (!root) {
                this.#complete = false
                continue
            }
            const uuid = KicadSheetHierarchy.#value(root, 'uuid')
            const pages = KicadSheetHierarchy.#pages(
                SExpressionTree.child(root, 'sheet_instances')
            )
            const version = Number(KicadSheetHierarchy.#value(root, 'version'))
            const top = {
                file: path,
                name: '',
                path: '/',
                page: pages.get('/') ?? pages.get('')
            }
            this.#sheets.push(top)
            this.#follow(top, [uuid], [path], {
                header,
                resolve,
                pages: version < SHEETS_HOLD_PAGES ? pages : null
            })
        }
        this.#number()
    }

    /**
     * Counts the sheets, a file used twice as two.
     * @returns {number}
     */
    get count() {
        return this.#sheets.length
    }

    /**
     * Says whether every file was there to look for further sheets.
     * @returns {boolean}
     */
    get complete() {
        return this.#complete
    }

    /**
     * Finds the sheet that shows a file. With several, it is that with the
     * lowest page.
     * @param {string} path Path of the schematic.
     * @returns {{ name: string, path: string, page: string } | undefined}
     */
    find(path) {
        const rank = ({ page }) =>
            KicadSheetHierarchy.#isNumber(page) ? Number(page) : Infinity
        let first
        for (const sheet of this.#sheets) {
            if (sheet.file !== path) continue
            if (!first || rank(sheet) < rank(first)) first = sheet
        }
        return first
    }

    /**
     * Adds the sheets of one schematic in the order in which KiCad numbers
     * them, which is from left to right and then from top to bottom.
     * @param {object} parent Sheet that shows the schematic.
     * @param {string[]} ids Identifiers of the sheets from the root to it.
     * @param {string[]} files Schematics from the root to it.
     * @param {object} source Access to the files and to the pages of old roots.
     */
    #follow(parent, ids, files, source) {
        const symbols = SExpressionTree.children(
            source.header(parent.file),
            'sheet'
        ).map((node) => {
            const at = SExpressionTree.child(node, 'at')
            return {
                node,
                x: Number(at?.[1]) || 0,
                y: Number(at?.[2]) || 0,
                id: KicadSheetHierarchy.#value(node, 'uuid')
            }
        })
        symbols.sort(
            (a, b) => a.x - b.x || a.y - b.y || (a.id < b.id ? -1 : a.id > b.id)
        )
        for (const { node, id } of symbols) {
            if (this.#sheets.length >= MAXIMUM_SHEETS) {
                this.#complete = false
                return
            }
            const name = KicadSheetHierarchy.#text(
                KicadSheetHierarchy.#field(node, 'name')
            )
            const file = source.resolve(
                parent.file,
                KicadSheetHierarchy.#field(node, 'file')
            )
            const sheet = {
                file,
                name,
                path: parent.path + name + '/',
                page: KicadSheetHierarchy.#page(node, id, ids, source.pages)
            }
            this.#sheets.push(sheet)
            if (!file || !source.header(file)) {
                this.#complete = false
            } else if (!files.includes(file)) {
                // KiCad refuses a sheet that shows one of its own parents.
                this.#follow(sheet, [...ids, id], [...files, file], source)
            }
        }
    }

    /**
     * Gives a sheet without a page its place in the order of the pages. There
     * whole numbers come first, then the sheets without a page.
     */
    #number() {
        let place = this.#sheets.filter(({ page }) =>
            KicadSheetHierarchy.#isNumber(page)
        ).length
        for (const sheet of this.#sheets) {
            if (sheet.page === undefined) sheet.page = String((place += 1))
        }
    }

    /**
     * Reads the page of a sheet from its own list or from that of an old root.
     * @param {Array} node Sheet symbol.
     * @param {string} id Identifier of the sheet symbol.
     * @param {string[]} ids Identifiers of its parents, that of the root first.
     * @param {Map<string, string> | null} rootPages Pages stated by an old root.
     * @returns {string | undefined}
     */
    static #page(node, id, ids, rootPages) {
        const full = '/' + [...ids, id].join('/')
        // Files of 2022 name the root in this path, older ones do not.
        const stated =
            rootPages?.get('/' + [...ids.slice(1), id].join('/')) ??
            rootPages?.get(full)
        if (stated !== undefined) return stated
        const parent = '/' + ids.join('/')
        for (const project of SExpressionTree.children(
            SExpressionTree.child(node, 'instances'),
            'project'
        )) {
            const page = KicadSheetHierarchy.#pages(project).get(parent)
            if (page !== undefined) return page
        }
        return undefined
    }

    /**
     * Lists the pages of a node by the path they belong to.
     * @param {Array | undefined} node Node with `path` entries.
     * @returns {Map<string, string>}
     */
    static #pages(node) {
        const pages = new Map()
        for (const entry of SExpressionTree.children(node, 'path')) {
            const page = SExpressionTree.child(entry, 'page')
            if (!page) continue
            // Files of 2020 end the path of a sheet with a slash.
            const path = String(entry[1] ?? '').replace(/(?<=.)\/$/u, '')
            // KiCad allows no blanks in a page and shows an empty one as "#".
            const text = String(page[1] ?? '')
            if (!pages.has(path))
                pages.set(path, text ? text.replace(/[\r\n\t ]/gu, '') : '#')
        }
        return pages
    }

    /**
     * Reads the name or the file of a sheet. KiCad 6 wrote these fields with a
     * blank between their words.
     * @param {Array} node Sheet symbol.
     * @param {'name' | 'file'} kind Wanted field.
     * @returns {string}
     */
    static #field(node, kind) {
        const field = SExpressionTree.children(node, 'property').find(
            (row) =>
                String(row[1]).replace(' ', '').toLowerCase() === 'sheet' + kind
        )
        return String(field?.[2] ?? '')
    }

    /**
     * Restores the characters KiCad escapes in a name. Braces that follow one
     * of the signs for markup or variables are no escape.
     * @param {string} text Stored name.
     * @returns {string}
     */
    static #text(text) {
        return text.replace(/(?<![$~^_])\{([a-z]+)\}/gu, (all, name) =>
            Object.hasOwn(ESCAPED, name) ? ESCAPED[name] : all
        )
    }

    /**
     * @param {Array} node Node with single values.
     * @param {string} name Name of the value.
     * @returns {string} The value or an empty string.
     */
    static #value(node, name) {
        return String(SExpressionTree.child(node, name)?.[1] ?? '')
    }

    /** @param {string | undefined} page Page. @returns {boolean} Whether it is a whole number. */
    static #isNumber(page) {
        return /^[+-]?\d+$/u.test(page ?? '')
    }
}
