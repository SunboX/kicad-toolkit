// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'
import { ArchiveEntryPath } from 'circuitjson-toolkit/project'
import { KicadEmbeddedWorksheet } from './KicadEmbeddedWorksheet.mjs'
import { KicadProjectMetadataParser } from './KicadProjectMetadataParser.mjs'
import { KicadSchematicHeader } from './KicadSchematicHeader.mjs'
import { KicadSheetHierarchy } from './KicadSheetHierarchy.mjs'
import { KicadWorksheetParser } from './KicadWorksheetParser.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

const PROJECT = /\.kicad_pro$/iu
const SCHEMATIC = /\.kicad_sch$/iu
const WORKSHEET = /\.kicad_wks$/iu
const DECODER = new TextDecoder()

/** Resolves the drawing sheet of each schematic from the supplied project files. */
export class KicadProjectDrawingSheet {
    #projects = new Map()
    #worksheets = new Map()
    #schematics = new Map()
    #headers = new Map()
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
            if (
                !PROJECT.test(entry.name) &&
                !WORKSHEET.test(entry.name) &&
                !SCHEMATIC.test(entry.name)
            )
                continue
            const path = KicadProjectDrawingSheet.#path(entry.name)
            if (!path) continue
            if (SCHEMATIC.test(path)) {
                this.#schematics.set(path, entry)
            } else if (WORKSHEET.test(path)) {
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
     * Lists the root schematics that can carry the selected embedded worksheet.
     * @param {string | Uint8Array | ArrayBuffer} data Contents of the .kicad_pro file.
     * @param {string} projectFileName Project path relative to the selection.
     * @returns {string[]} Normalized root paths, or none for an external or absent choice.
     */
    static embeddedRoots(data, projectFileName) {
        try {
            const metadata = KicadProjectMetadataParser.parse(
                KicadProjectDrawingSheet.#text(data)
            )
            if (
                !KicadEmbeddedWorksheet.isReference(
                    KicadProjectDrawingSheet.#selection(metadata)
                )
            )
                return []
            return KicadProjectDrawingSheet.#rootPaths(
                metadata,
                projectFileName
            )
        } catch {
            return []
        }
    }

    /**
     * KiCad 10 stores root filenames explicitly. Older projects name the
     * root schematic after the project.
     * @param {object} metadata Parsed project file.
     * @param {string} fileName Project path within its directory selection or ZIP.
     * @returns {string[]} Root schematics in the order of the project.
     */
    static #rootPaths(metadata, fileName) {
        const path = KicadProjectDrawingSheet.#path(fileName)
        if (!PROJECT.test(path)) return []
        if (!metadata.topLevelSheets.length) {
            return [path.replace(PROJECT, '.kicad_sch')]
        }
        const roots = metadata.topLevelSheets.map((row) =>
            KicadProjectDrawingSheet.#resolve(row?.filename, path, SCHEMATIC)
        )
        return [...new Set(roots.filter(Boolean))]
    }

    /**
     * Applies the project's selected drawing sheet to one native schematic.
     * @param {object} document Parsed schematic before publication.
     */
    apply(document) {
        const { fileName, schematic } = document
        const path = KicadProjectDrawingSheet.#path(fileName)
        if (!path || !schematic || !this.#projects.size) return
        this.#remember(path, schematic.kicadAst)
        const project = this.#owner(path, schematic.kicadAst)
        if (!project) return
        const { sheet } = schematic
        sheet.projectFileName = project.projectFileName
        sheet.projectName = project.name
        sheet.projectParameters = project.variables
        this.#place(project, path, schematic)
        if (!project.pageLayoutFile) return
        const worksheet = KicadEmbeddedWorksheet.isReference(
            project.pageLayoutFile
        )
            ? this.#embedded(project)
            : project.worksheet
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
        const visible = KicadProjectDrawingSheet.#hasDrawing(worksheet)
        sheet.worksheet = worksheet
        sheet.borderOn = visible
        sheet.titleBlockOn = visible
    }

    /**
     * States which sheet of the project a schematic shows: its page, its
     * name, its path, and the number of all sheets.
     * @param {object} project Project that owns the schematic.
     * @param {string} path Normalized schematic name.
     * @param {object} schematic Parsed schematic.
     */
    #place(project, path, schematic) {
        const { titleBlock } = schematic.sheet
        const listed = project.sheets.length
        const hierarchy = this.#hierarchy(project)
        const place = hierarchy.find(path)
        // A schematic outside the hierarchy is the root of its own.
        const page =
            place?.page ??
            schematic.sheetInstances.find((item) => item.path === '/')?.page
        if (page) titleBlock.sheetNumber = String(page)
        // Sheets below a missing file are known only from the project's list.
        const total =
            place && hierarchy.complete
                ? hierarchy.count
                : Math.max(place ? hierarchy.count : 0, listed)
        if (total) titleBlock.sheetTotal = String(total)
        titleBlock.sheetPath = place?.path ?? '/'
        if (place?.name) {
            titleBlock.sheetName = place.name
            return
        }
        const uuid = SExpressionTree.child(schematic.kicadAst, 'uuid')?.[1]
        const name = project.sheets.find((row) => row[0] === uuid)?.[1]
        if (typeof name === 'string') titleBlock.sheetName = name
    }

    /**
     * Follows the sheets of a project once.
     * @param {object} project Project with its root paths.
     * @returns {KicadSheetHierarchy}
     */
    #hierarchy(project) {
        project.hierarchy ??= new KicadSheetHierarchy(
            project.roots,
            (path) => this.#header(path),
            (parent, reference) => this.#child(parent, reference)
        )
        return project.hierarchy
    }

    /**
     * Finds the file of a sheet. Its name counts from the folder of the
     * schematic that holds the sheet and does not leave the archive.
     * @param {string} parent Normalized path of that schematic.
     * @param {string} reference File name in the sheet symbol.
     * @returns {string} Path of a supplied schematic or an empty string.
     */
    #child(parent, reference) {
        const entry = this.#schematics.get(parent)
        if (!entry) return ''
        const child = KicadProjectDrawingSheet.#resolve(
            reference,
            entry.packed?.member.name || entry.name,
            SCHEMATIC
        )
        const path = KicadProjectDrawingSheet.#archiveRoot(entry) + child
        return child && this.#schematics.has(path) ? path : ''
    }

    /**
     * Keeps what the project needs of a schematic for subsequent pages.
     * @param {string} path Schematic path in the selection.
     * @param {Array} root Complete schematic tree.
     */
    #remember(path, root) {
        this.#headers.set(path, KicadSchematicHeader.of(root))
    }

    /**
     * A viewer can request a child before its root. In that case read the root
     * directly from the same bounded archive, without publishing an extra document.
     * @param {string} path Normalized root or parent sheet path.
     * @returns {Array | null} Header of a readable schematic.
     */
    #header(path) {
        if (this.#headers.has(path)) return this.#headers.get(path)
        const entry = this.#schematics.get(path)
        if (!entry) return null
        let header = null
        try {
            // The progress shown is that of the document being opened.
            header = WorkProgress.during(null, () =>
                KicadSchematicHeader.read(
                    KicadProjectDrawingSheet.#text(this.#read(entry))
                )
            )
        } catch {
            // The regular document parser reports corrupt entries separately.
        }
        this.#headers.set(path, header)
        return header
    }

    /**
     * Reads the selected file once per project, even when projects use the same
     * embedded filename. An external file cannot replace a missing embedded file.
     * @param {object} project Project with its root paths.
     * @returns {object | null} Selected worksheet, if available.
     */
    #embedded(project) {
        if (Object.hasOwn(project, 'embeddedWorksheet'))
            return project.embeddedWorksheet
        const reference = project.pageLayoutFile
        project.embeddedWorksheet = null
        for (const path of project.roots) {
            const root = this.#header(path)
            if (!root) continue
            try {
                const bytes = KicadEmbeddedWorksheet.read(root, reference)
                if (!bytes) continue
                project.embeddedWorksheet = KicadWorksheetParser.parse(
                    KicadProjectDrawingSheet.#text(bytes),
                    { fileName: reference }
                )
                break
            } catch {
                // A second top-level sheet may carry a readable copy.
            }
        }
        return project.embeddedWorksheet
    }

    /**
     * The project may have been renamed without renaming its root. In the
     * absence of a declaration only a unique candidate can resolve the layout.
     * @param {object} entry Project file.
     * @param {object} metadata Parsed project.
     * @returns {string[]} Safe root paths within this project.
     */
    #roots(entry, metadata) {
        const member = entry.packed?.member.name || entry.name
        const prefix = KicadProjectDrawingSheet.#archiveRoot(entry)
        const roots = KicadProjectDrawingSheet.#rootPaths(metadata, member).map(
            (path) => prefix + path
        )
        if (metadata.topLevelSheets.length || this.#schematics.has(roots[0]))
            return roots
        if (
            !KicadEmbeddedWorksheet.isReference(
                KicadProjectDrawingSheet.#selection(metadata)
            )
        )
            return roots
        const candidates = [...this.#schematics.keys()].filter((path) => {
            const projects = this.#enclosingProjects(path)
            return projects?.length === 1 && projects[0] === entry
        })
        if (candidates.length === 1) return candidates
        const marked = candidates.filter((path) => {
            const instances = SExpressionTree.child(
                this.#header(path),
                'sheet_instances'
            )
            return SExpressionTree.children(instances, 'path').some(
                (item) => item[1] === '/'
            )
        })
        return marked.length === 1 ? marked : []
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
     * Finds possible projects without walking above the containing archive.
     * @param {string} path Normalized schematic name.
     * @returns {object[] | undefined} Project entries in the nearest folder.
     */
    #enclosingProjects(path) {
        let folder = KicadProjectDrawingSheet.#folder(path)
        while (!this.#projects.has(folder)) {
            if (!folder || this.#archiveRoots.has(folder)) return
            folder = KicadProjectDrawingSheet.#folder(folder)
        }
        return this.#projects.get(folder)
    }

    /**
     * Uses the nearest owning folder. For sibling projects an exact stem,
     * a declared sheet, a sheet UUID or a hierarchy link identifies its owner.
     * @param {string} path Normalized schematic name.
     * @param {Array} root Schematic file tree.
     * @returns {object | undefined} Project metadata when ownership is unambiguous.
     */
    #owner(path, root) {
        const entries = this.#enclosingProjects(path)
        if (!entries) {
            // A declared root or a child may live beside the project folder.
            // Only explicit links within the same input archive can claim it.
            const archive = this.#schematics.get(path)?.packed?.bytes
            const linked = [...this.#projects.values()]
                .flat()
                .filter((entry) => entry.packed?.bytes === archive)
                .map((entry) => this.#project(entry))
                .filter((project) => project && this.#contains(project, path))
            return linked.length === 1 ? linked[0] : undefined
        }
        if (entries.length === 1) return this.#project(entries[0])
        const projects = entries
            .map((entry) => this.#project(entry))
            .filter(Boolean)
        const direct = projects.filter((project) =>
            project.roots.includes(path)
        )
        if (direct.length) return direct.length === 1 ? direct[0] : undefined
        const stem = path.replace(SCHEMATIC, '')
        const matching = projects.filter(
            (project) => project.projectFileName.replace(PROJECT, '') === stem
        )
        if (matching.length === 1) return matching[0]
        const uuid = SExpressionTree.child(root, 'uuid')?.[1]
        const owners = projects.filter(
            (project) => uuid && project.sheets.some((row) => row[0] === uuid)
        )
        if (owners.length === 1) return owners[0]
        const linked = projects.filter((project) =>
            this.#contains(project, path)
        )
        return linked.length === 1 ? linked[0] : undefined
    }

    /**
     * Follows only structural, project-relative sheet references. A sheet's
     * instance UUID in the parent can differ from its own file UUID.
     * @param {object} project Project with its root paths.
     * @param {string} path Schematic whose owner is ambiguous.
     * @returns {boolean} Whether a root reaches the requested file.
     */
    #contains(project, path) {
        return (
            project.roots.includes(path) ||
            Boolean(this.#hierarchy(project).find(path))
        )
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
            const { textVariables, sheets } = metadata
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
                projectFileName: entry.name,
                roots: this.#roots(entry, metadata),
                sheets: sheets.filter(Array.isArray),
                variables,
                worksheet: this.#external(
                    entry,
                    pageLayoutFile,
                    prefix,
                    relative
                )
            }
        } catch {
            // Unreadable project metadata has the same layout as a standalone sheet.
        }
        this.#parsed.set(entry, project)
        return project
    }

    /**
     * Match only files provided in this import. The project may have moved
     * from a machine with a different drive, home or KiCad template directory.
     * A file chooser can also discard every directory of a selected path.
     * @param {object} entry Project file.
     * @param {string} reference Worksheet setting.
     * @param {string} prefix Archive namespace, empty for loose files.
     * @param {string} relative Already validated relative path.
     * @returns {object | null} Resolved layout, if unambiguous.
     */
    #external(entry, reference, prefix, relative) {
        if (!reference || KicadEmbeddedWorksheet.isReference(reference))
            return null
        if (relative && this.#worksheets.has(prefix + relative)) {
            return this.#worksheet(prefix + relative)
        }
        const path = reference.replaceAll('\\', '/')
        // Neither the host environment nor remote URLs are inspected here.
        const external = /^(?:[a-z]:|~|\$\{[a-z_][a-z0-9_]*\})?\//iu.test(path)
        const loose = !entry.packed && !entry.name.includes('/')
        if (!external && !(loose && path.includes('/'))) return null
        if (!WORKSHEET.test(path) || /[\p{Cc}?#%]/u.test(path)) return null
        const local = path.replace(
            /^(?:[a-z]:|~|\$\{[a-z_][a-z0-9_]*\})?\/+/iu,
            ''
        )
        if (/[:$]/u.test(local)) return null
        const parts = local.split('/').filter((part) => part && part !== '.')
        if (parts.includes('..') && (external || !loose)) return null
        const leaf = parts.at(-1)
        if (!leaf) return null
        const folder = KicadProjectDrawingSheet.#folder(entry.name)
        const candidates = []
        for (const [name, candidate] of this.#worksheets) {
            if (
                KicadProjectDrawingSheet.#archiveRoot(candidate) !== prefix ||
                Boolean(candidate.packed) !== Boolean(entry.packed)
            )
                continue
            const localName = name.slice(prefix.length)
            if (localName.split('/').at(-1) !== leaf) continue
            // A bare filename explicitly supplied alongside a project is
            // useful even if the original absolute path is not available.
            if (name === folder + leaf || (loose && name === leaf)) {
                candidates.push(name)
                continue
            }
            if (!external || !name.startsWith(folder)) continue
            const suffix = name.slice(folder.length)
            if (
                parts.length > 1 &&
                !('/' + parts.join('/')).endsWith('/' + suffix) &&
                !('/' + suffix).endsWith('/' + parts.join('/'))
            )
                continue
            if (this.#belongsToSubproject(name, folder)) continue
            candidates.push(name)
        }
        return candidates.length === 1 ? this.#worksheet(candidates[0]) : null
    }

    /**
     * @param {string} name Candidate drawing sheet.
     * @param {string} folder Parent project folder.
     * @returns {boolean} Whether a nested project owns this path.
     */
    #belongsToSubproject(name, folder) {
        let current = KicadProjectDrawingSheet.#folder(name)
        while (current && current !== folder) {
            if (this.#projects.has(current)) return true
            current = KicadProjectDrawingSheet.#folder(current)
        }
        return false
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
