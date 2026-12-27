// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ArchiveEntryPath } from 'circuitjson-toolkit/project'
import { KicadProjectMetadataParser } from './KicadProjectMetadataParser.mjs'
import { KicadWorksheetParser } from './KicadWorksheetParser.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const PROJECT = /\.kicad_pro$/iu
const WORKSHEET = /\.kicad_wks$/iu
const DECODER = new TextDecoder()

/** Resolves the drawing sheet of each schematic from the supplied project files. */
export class KicadProjectDrawingSheet {
    #projects = new Map()
    #worksheets = new Map()
    #parsed = new Map()
    #archiveRoots = new Set()
    #read

    /**
     * Indexes names only. Layouts are read on demand before the first sheet is shown.
     * @param {object[]} entries Project files with their paths.
     * @param {(entry: object) => Uint8Array} [read] Reads one file, checking its archive if packed.
     */
    constructor(entries, read = (entry) => entry.bytes) {
        this.#read = read
        for (const entry of entries) {
            if (entry.packed) {
                this.#archiveRoots.add(
                    KicadProjectDrawingSheet.#archiveRoot(entry)
                )
            }
            if (!PROJECT.test(entry.name) && !WORKSHEET.test(entry.name))
                continue
            const path = KicadProjectDrawingSheet.#path(entry.name)
            if (!path) continue
            if (WORKSHEET.test(path)) {
                this.#worksheets.set(path, entry)
            } else {
                const folder = KicadProjectDrawingSheet.#folder(path)
                if (!this.#projects.has(folder)) this.#projects.set(folder, [])
                this.#projects.get(folder).push(entry)
            }
        }
    }

    /**
     * Returns the worksheet path within the supplied folder or archive.
     * No local files, environment variables or network resources are accessed.
     * @param {string | Uint8Array | ArrayBuffer} data Contents of the .kicad_pro file.
     * @param {string} [projectFileName] Project path relative to the supplied root.
     * @returns {string} Normalized path or an empty string for absent or unsafe references.
     */
    static relativePath(data, projectFileName = '') {
        try {
            const metadata = KicadProjectMetadataParser.parse(
                KicadProjectDrawingSheet.#text(data)
            )
            return KicadProjectDrawingSheet.#resolve(
                KicadProjectDrawingSheet.#selection(metadata),
                projectFileName
            )
        } catch {
            return ''
        }
    }

    /**
     * Applies the project's selected drawing sheet to one native schematic.
     * @param {object} document Parsed schematic before publication.
     */
    apply(document) {
        const { fileName, schematic } = document
        const path = KicadProjectDrawingSheet.#path(fileName)
        if (!path || !schematic) return
        const project = this.#owner(path, schematic.kicadAst)
        if (!project?.pageLayoutFile) return
        const worksheet = project.worksheet
        if (!worksheet) {
            document.diagnostics.push({
                severity: 'warning',
                code: 'KICAD_DRAWING_SHEET_UNAVAILABLE',
                source: fileName,
                message:
                    'The project drawing sheet is unavailable. Using the default drawing sheet.'
            })
            return
        }
        const { sheet, sheetInstances } = schematic
        const visible = KicadProjectDrawingSheet.#hasDrawing(worksheet)
        sheet.worksheet = worksheet
        sheet.borderOn = visible
        sheet.titleBlockOn = visible
        sheet.projectName = project.name
        sheet.projectParameters = project.variables
        const page = sheetInstances.find((item) => item.path === '/')?.page
        if (page) sheet.titleBlock.sheetNumber = String(page)
        if (project.sheets.length) {
            sheet.titleBlock.sheetTotal = String(project.sheets.length)
            const uuid = SExpressionTree.child(schematic.kicadAst, 'uuid')?.[1]
            const name = project.sheets.find((row) => row[0] === uuid)?.[1]
            if (typeof name === 'string') sheet.titleBlock.sheetName = name
        }
    }

    /**
     * A blank KiCad worksheet can contain a zero-length segment. Equal
     * numbers at different reference corners still span part of the page.
     * @param {object} worksheet Parsed worksheet.
     * @returns {boolean} Whether the template defines any drawing.
     */
    static #hasDrawing(worksheet) {
        return Boolean(
            worksheet.polygons.length ||
            worksheet.bitmaps.length ||
            worksheet.texts.some((item) => item.text.trim()) ||
            [...worksheet.lines, ...worksheet.rectangles].some((item) => {
                const start = SExpressionTree.child(item.raw, 'start')
                const end = SExpressionTree.child(item.raw, 'end')
                return (
                    item.start.x !== item.end.x ||
                    item.start.y !== item.end.y ||
                    (start?.[3] || 'rbcorner') !== (end?.[3] || 'rbcorner')
                )
            })
        )
    }

    /**
     * Uses the nearest owning folder. For sibling projects an exact stem,
     * a declared top-level sheet or an unambiguous sheet UUID identifies the owner.
     * @param {string} path Normalized schematic name.
     * @param {Array} root Schematic file tree.
     * @returns {object | undefined} Project metadata when ownership is unambiguous.
     */
    #owner(path, root) {
        let folder = KicadProjectDrawingSheet.#folder(path)
        while (!this.#projects.has(folder)) {
            if (!folder || this.#archiveRoots.has(folder)) return
            folder = KicadProjectDrawingSheet.#folder(folder)
        }
        const entries = this.#projects.get(folder)
        if (entries.length === 1) return this.#project(entries[0])
        const stem = path.replace(/\.kicad_sch$/iu, '')
        const exact = entries.filter(
            (entry) => entry.name.replace(PROJECT, '') === stem
        )
        if (exact.length === 1) return this.#project(exact[0])
        const uuid = SExpressionTree.child(root, 'uuid')?.[1]
        const owners = entries
            .map((entry) => this.#project(entry))
            .filter(
                (project) =>
                    project &&
                    (project.roots.includes(path) ||
                        (uuid && project.sheets.some((row) => row[0] === uuid)))
            )
        return owners.length === 1 ? owners[0] : undefined
    }

    /**
     * Reads each project's selection once. An invalid companion must not cost its schematic.
     * @param {object} entry Project file.
     * @returns {object | null} Properties used by the drawing sheet.
     */
    #project(entry) {
        if (this.#parsed.has(entry)) return this.#parsed.get(entry)
        let project = null
        try {
            const metadata = KicadProjectMetadataParser.parse(
                KicadProjectDrawingSheet.#text(this.#read(entry)),
                { fileName: entry.name }
            )
            const { topLevelSheets, textVariables, sheets } = metadata
            const pageLayoutFile = KicadProjectDrawingSheet.#selection(metadata)
            // Resolve .. inside the ZIP member namespace, before adding the archive folder.
            const member = entry.packed?.member.name || entry.name
            const prefix = KicadProjectDrawingSheet.#archiveRoot(entry)
            const relative = KicadProjectDrawingSheet.#resolve(
                pageLayoutFile,
                member
            )
            const variables = Object.fromEntries(
                Object.entries(textVariables).filter(
                    ([, value]) => typeof value === 'string'
                )
            )
            project = {
                name: metadata.summary.title,
                pageLayoutFile,
                roots: topLevelSheets.map((row) =>
                    KicadProjectDrawingSheet.#resolve(
                        row?.filename,
                        entry.name,
                        /\.kicad_sch$/iu
                    )
                ),
                sheets: sheets.filter(Array.isArray),
                variables,
                worksheet: relative ? this.#worksheet(prefix + relative) : null
            }
        } catch {
            // Unreadable project metadata has the same layout as a standalone sheet.
        }
        this.#parsed.set(entry, project)
        return project
    }

    /**
     * Reads the exact referenced template once, regardless of entry or display order.
     * @param {string} path Path in the project.
     * @returns {object | null} Parsed worksheet or null for a missing or invalid one.
     */
    #worksheet(path) {
        const entry = this.#worksheets.get(path)
        if (!entry) return null
        if (!this.#parsed.has(entry)) {
            try {
                const worksheet = KicadWorksheetParser.parse(
                    KicadProjectDrawingSheet.#text(this.#read(entry)),
                    { fileName: path }
                )
                this.#parsed.set(entry, worksheet)
            } catch {
                this.#parsed.set(entry, null)
            }
        }
        return this.#parsed.get(entry)
    }

    /** @param {object} metadata Parsed project file. @returns {string} Schematic layout selection. */
    static #selection(metadata) {
        const path = metadata.rawProject.schematic?.page_layout_descr_file
        return typeof path === 'string' ? path.trim() : ''
    }

    /**
     * Resolves project-relative references, including KiCad's project directory variable.
     * @param {string} reference Configured path.
     * @param {string} fileName Project file in the same folder or archive.
     * @param {RegExp} [suffix] Required file extension.
     * @returns {string} Safe path or an empty string.
     */
    static #resolve(reference, fileName, suffix = WORKSHEET) {
        if (typeof reference !== 'string' || typeof fileName !== 'string')
            return ''
        const path = reference
            .trim()
            .replaceAll('\\', '/')
            .replace(/^\$\{KIPRJMOD\}\//u, '')
        if (!suffix.test(path) || /^[~/]/u.test(path)) return ''
        const project = fileName && KicadProjectDrawingSheet.#path(fileName)
        if (fileName && !project) return ''
        return KicadProjectDrawingSheet.#path(
            KicadProjectDrawingSheet.#folder(project) + path
        )
    }

    /**
     * Rejects URL syntax, encoded separators, control bytes and unresolved variables.
     * @param {string} path File path relative to the selection.
     * @returns {string} Safe normalized path or an empty string.
     */
    static #path(path) {
        if (typeof path !== 'string' || /[\p{Cc}:?#$%]/u.test(path)) return ''
        try {
            return ArchiveEntryPath.normalize(path)
        } catch {
            return ''
        }
    }

    /** @param {object} entry Project file. @returns {string} Virtual parent folder of its ZIP members. */
    static #archiveRoot(entry) {
        return entry.packed
            ? entry.name.slice(0, -entry.packed.member.name.length)
            : ''
    }

    /** @param {string} path Normalized path. @returns {string} Parent folder with its final slash. */
    static #folder(path) {
        return path.slice(0, path.lastIndexOf('/', path.length - 2) + 1)
    }

    /** @param {string | Uint8Array | ArrayBuffer} data Project or worksheet. @returns {string} UTF-8 text. */
    static #text(data) {
        return typeof data === 'string'
            ? data.replace(/^\uFEFF/u, '')
            : DECODER.decode(data)
    }
}
