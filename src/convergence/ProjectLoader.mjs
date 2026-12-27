// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import {
    ToolkitAsset,
    ToolkitDiagnostic,
    ToolkitError,
    ToolkitProgress,
    WorkProgress
} from 'circuitjson-toolkit/parser'
import {
    ArchiveEntryPath,
    ArchiveLimits,
    ProjectResult
} from 'circuitjson-toolkit/project'

import { KicadProjectDrawingSheet } from '../core/kicad/KicadProjectDrawingSheet.mjs'
import { KicadDocumentBuilder } from './KicadDocumentBuilder.mjs'
import { KicadLoadEstimate } from './KicadLoadEstimate.mjs'
import { KicadViewModel } from './KicadViewModel.mjs'
import { KicadAsyncInputOwnership } from './KicadAsyncInputOwnership.mjs'
import { KicadProjectArchive } from './KicadProjectArchive.mjs'
import { KicadProjectReading } from './KicadProjectReading.mjs'
import { KicadSharedSuffix } from './KicadSharedSuffix.mjs'
import { KicadWorkerClient } from './KicadWorkerClient.mjs'
import { Parser } from './Parser.mjs'
import { ParserInput } from './ParserInput.mjs'

const ABORTED_GETTER = Object.getOwnPropertyDescriptor(
    AbortSignal.prototype,
    'aborted'
)?.get
const PARSER_OPTION_KEYS = [
    'preserveRaw',
    'decodeAssets',
    'extensions',
    'reports',
    'retainSource',
    'worker',
    'transferInput',
    'transferResult',
    'signal',
    'onProgress'
]
const EXTENSION_IDS = new Set([
    'kicad.native-model',
    KicadViewModel.EXTENSION_ID,
    'kicad.project-context',
    'kicad.entry-order',
    'kicad.archive'
])

/** Loads app-shaped KiCad entries into canonical project envelopes. */
export class ProjectLoader {
    /** @param {object[]} entries Entries. @param {object} [options] Options. @returns {object} Project. */
    static load(entries, options = {}) {
        try {
            const normalized = ProjectLoader.#normalizeOptions(options)
            if (normalized.worker === true) {
                throw ProjectLoader.#error(
                    'Synchronous KiCad project loading cannot use a worker.',
                    'ERR_WORKER_SYNC_UNAVAILABLE',
                    'unsupported'
                )
            }
            ProjectLoader.#assertNotCancelled(normalized.signal)
            const snapshot = ProjectLoader.#snapshotEntries(
                entries,
                normalized.archiveLimits.maxEntries,
                normalized.decodeAssets
            )
            const classified = ProjectLoader.#classify(snapshot, normalized)
            ProjectLoader.#assertNotCancelled(normalized.signal)
            return ProjectLoader.#build(classified, normalized, entries)
        } catch (error) {
            throw ProjectLoader.#loadError(error)
        }
    }

    /** @param {object[]} entries Entries. @param {object} [options] Options. @returns {object} Result. */
    static tryLoad(entries, options = {}) {
        try {
            return { ok: true, value: ProjectLoader.load(entries, options) }
        } catch (error) {
            const normalized = ProjectLoader.#loadError(error)
            return {
                ok: false,
                error: normalized,
                diagnostics: [
                    ToolkitDiagnostic.create({
                        code: normalized.code,
                        severity: 'error',
                        message: normalized.message,
                        source: normalized.source
                    })
                ]
            }
        }
    }

    /** @param {object[]} entries Entries. @param {object} [options] Options. @returns {Promise<object>} Project. */
    static async loadAsync(entries, options = {}) {
        let normalized
        const entriesOwned = KicadAsyncInputOwnership.ownsProject(entries)
        try {
            normalized = ProjectLoader.#normalizeOptions(options)
            ProjectLoader.#assertNotCancelled(normalized.signal)
        } catch (error) {
            throw ProjectLoader.#inputError(error)
        }
        const useWorker =
            normalized.worker === true ||
            (normalized.worker === 'auto' &&
                normalized.retainSource !== 'reference' &&
                KicadWorkerClient.isAvailable())
        if (useWorker) {
            const attempt = await KicadWorkerClient.loadProjectAttempt(
                entries,
                // Functions of a viewer cannot be sent to a worker.
                { ...normalized, firstDocument: undefined }
            )
            if (attempt.ok) return attempt.value
            if (normalized.worker !== 'auto' || !attempt.unavailable) {
                throw ProjectLoader.#loadError(attempt.error)
            }
            KicadWorkerClient.dispose()
        }
        let snapshot
        try {
            snapshot = entriesOwned
                ? ProjectLoader.#markReceiverEntries(
                      entries,
                      normalized.archiveLimits.maxEntries
                  )
                : ProjectLoader.#snapshotEntries(
                      entries,
                      normalized.archiveLimits.maxEntries,
                      normalized.decodeAssets
                  )
        } catch (error) {
            throw ProjectLoader.#inputError(error)
        }
        let progress = ProjectLoader.#progress(normalized, {
            stage: 'detect',
            completed: 0,
            total: 0,
            message: 'Detecting KiCad project entries.'
        })
        await ProjectLoader.#yieldTurn()
        ProjectLoader.#assertNotCancelled(normalized.signal)
        let classified
        try {
            classified = ProjectLoader.#classify(snapshot, normalized)
        } catch (error) {
            throw ProjectLoader.#inputError(error)
        }
        const reading = new KicadProjectReading(
            classified.candidates,
            normalized.firstDocument
        )
        const steps = KicadLoadEstimate.progress(reading.entries, normalized)
        progress = ProjectLoader.#progress(
            normalized,
            {
                stage: 'project',
                completed: 0,
                total: classified.candidates.length,
                message: 'Loading KiCad project entries.',
                work: steps.work
            },
            progress
        )
        for (const [index, entry] of reading.entries.entries()) {
            await ProjectLoader.#yieldTurn()
            ProjectLoader.#assertNotCancelled(normalized.signal)
            steps.read(index, () =>
                ProjectLoader.#parseCandidate(
                    entry,
                    classified,
                    normalized,
                    entries,
                    reading
                )
            )
            progress = ProjectLoader.#progress(
                normalized,
                {
                    stage: 'project',
                    completed: index + 1,
                    total: classified.candidates.length,
                    detail: entry.name,
                    message: 'Loaded KiCad project entry.',
                    work: steps.work
                },
                progress
            )
        }
        const project = ProjectLoader.#finish(classified, normalized, reading)
        ProjectLoader.#progress(
            normalized,
            {
                stage: 'complete',
                completed: classified.candidates.length,
                total: classified.candidates.length,
                message: 'KiCad project loading complete.'
            },
            progress
        )
        ProjectLoader.#assertNotCancelled(normalized.signal)
        return project
    }

    /** @param {unknown} entries Entries. @returns {boolean} Support. */
    static supports(entries) {
        try {
            const options = ProjectLoader.#normalizeOptions({
                worker: false,
                decodeAssets: 'none',
                extensions: 'none'
            })
            const descriptors = ProjectLoader.#entryArray(entries)
            const count = descriptors.length.value
            ProjectLoader.#assertLimit(
                'maxEntries',
                options.archiveLimits.maxEntries,
                count
            )
            const prepared = []
            for (let index = 0; index < count; index += 1) {
                const fields = ParserInput.plainFields(
                    descriptors[String(index)].value,
                    'KiCad project entry must be a plain object.'
                )
                if (!ParserInput.isData(fields.data)) return false
                ToolkitAsset.prepareAll(
                    fields.assets === undefined ? [] : fields.assets,
                    { mode: options.decodeAssets }
                )
                prepared.push({
                    name: ArchiveEntryPath.normalize(
                        ParserInput.fileName(fields.name)
                    ),
                    bytes: fields.data
                })
            }
            ArchiveEntryPath.unique(prepared.map((entry) => entry.name))
            return KicadProjectArchive.expand(
                prepared,
                options.archiveLimits,
                0
            ).entries.some(ProjectLoader.#isDocument)
        } catch {
            return false
        }
    }

    /** @param {unknown} options Options. @returns {object} Normalized options. */
    static #normalizeOptions(options) {
        try {
            const fields = ParserInput.plainFields(
                options,
                'KiCad project options must be a plain object.'
            )
            const parserOptions = {}
            for (const key of PARSER_OPTION_KEYS) {
                if (Object.hasOwn(fields, key)) parserOptions[key] = fields[key]
            }
            const normalized = ParserInput.normalize(
                { fileName: 'project.kicad_pcb', data: '' },
                parserOptions
            ).options
            ProjectLoader.#assertExtensions(normalized.extensions)
            if (normalized.signal !== undefined && normalized.signal !== null) {
                ProjectLoader.#signalState(normalized.signal)
            }
            return {
                ...normalized,
                firstDocument: KicadProjectReading.viewer(fields.firstDocument),
                documentProgress: fields.documentProgress === true,
                archiveLimits: ArchiveLimits.normalize(fields.archiveLimits)
            }
        } catch (error) {
            throw ProjectLoader.#inputError(error)
        }
    }

    /**
     * Owns project names, bytes, and assets before callbacks or async turns.
     * @param {unknown} entries Caller entries.
     * @param {number} maximumEntries Configured entry ceiling.
     * @param {'none' | 'metadata' | 'full'} assetMode Asset ownership mode.
     * @returns {Record<string, any>[]} Stable entry snapshots.
     */
    static #snapshotEntries(entries, maximumEntries, assetMode) {
        const descriptors = ProjectLoader.#entryArray(entries)
        const count = descriptors.length.value
        ProjectLoader.#assertLimit('maxEntries', maximumEntries, count)
        const snapshot = new Array(count)
        for (let index = 0; index < count; index += 1) {
            const fields = ParserInput.plainFields(
                descriptors[String(index)].value,
                'KiCad project entry must be a plain object.'
            )
            const rawName = ParserInput.fileName(fields.name)
            if (!rawName) {
                throw ProjectLoader.#inputError(
                    new TypeError(
                        'KiCad project entry names must be non-empty safe scalars.'
                    )
                )
            }
            if (!ParserInput.isData(fields.data)) {
                throw ProjectLoader.#inputError(
                    new TypeError('KiCad project entry data is invalid.'),
                    rawName
                )
            }
            let assetBytes = 0
            let assets
            try {
                assets = ToolkitAsset.prepareAll(
                    fields.assets === undefined ? [] : fields.assets,
                    {
                        mode: assetMode,
                        acceptPayload: (byteLength) => {
                            assetBytes += byteLength
                        }
                    }
                )
            } catch (error) {
                throw ProjectLoader.#inputError(error, rawName)
            }
            const entry = {
                name: ArchiveEntryPath.normalize(rawName),
                data:
                    typeof fields.data === 'string'
                        ? fields.data
                        : ParserInput.bytes(fields.data),
                assets,
                assetBytes
            }
            snapshot[index] = entry
        }
        return snapshot
    }

    /**
     * Validates structured-cloned entries as receiver-owned snapshots.
     * @param {unknown} entries Worker-received entries.
     * @param {number} maximumEntries Configured entry ceiling.
     * @returns {Record<string, any>[]} Same dense array.
     */
    static #markReceiverEntries(entries, maximumEntries) {
        const descriptors = ProjectLoader.#entryArray(entries)
        const count = descriptors.length.value
        ProjectLoader.#assertLimit('maxEntries', maximumEntries, count)
        for (let index = 0; index < count; index += 1) {
            ParserInput.plainFields(
                descriptors[String(index)].value,
                'KiCad project entry must be a plain object.'
            )
        }
        return entries
    }

    /** @param {unknown} entries Entries. @param {object} options Options. @returns {object} Classified entries. */
    static #classify(entries, options) {
        const descriptors = ProjectLoader.#entryArray(entries)
        const count = descriptors.length.value
        if (!count) {
            throw ProjectLoader.#inputError(
                new TypeError('KiCad project entries must be nonempty.')
            )
        }
        ProjectLoader.#assertLimit(
            'maxEntries',
            options.archiveLimits.maxEntries,
            count
        )
        const prepared = []
        const attachedAssets = []
        let totalBytes = 0
        for (let index = 0; index < count; index += 1) {
            const entry = descriptors[String(index)].value
            const fields = ParserInput.plainFields(
                entry,
                'KiCad project entry must be a plain object.'
            )
            const name = ArchiveEntryPath.normalize(fields.name)
            if (!ParserInput.isData(fields.data)) {
                throw ProjectLoader.#inputError(
                    new TypeError('KiCad project entry data is invalid.'),
                    name
                )
            }
            const bytes =
                typeof fields.data === 'string'
                    ? ParserInput.bytes(fields.data)
                    : fields.data instanceof Uint8Array
                      ? fields.data
                      : ParserInput.bytes(fields.data)
            ProjectLoader.#assertLimit(
                'maxEntryBytes',
                options.archiveLimits.maxEntryBytes,
                bytes.byteLength,
                name
            )
            totalBytes += bytes.byteLength
            ProjectLoader.#assertLimit(
                'maxTotalBytes',
                options.archiveLimits.maxTotalBytes,
                totalBytes,
                name
            )
            let assetBytes = fields.assetBytes
            let assets = fields.assets
            if (
                !Array.isArray(assets) ||
                !Number.isSafeInteger(assetBytes) ||
                assetBytes < 0
            ) {
                assetBytes = 0
                try {
                    assets = ToolkitAsset.prepareAll(
                        fields.assets === undefined ? [] : fields.assets,
                        {
                            mode: options.decodeAssets,
                            acceptPayload: (byteLength) => {
                                assetBytes += byteLength
                            }
                        }
                    )
                } catch (error) {
                    throw ProjectLoader.#inputError(error, name)
                }
            }
            const entryBytes = bytes.byteLength + assetBytes
            totalBytes += assetBytes
            ProjectLoader.#assertLimit(
                'maxEntryBytes',
                options.archiveLimits.maxEntryBytes,
                entryBytes,
                name
            )
            ProjectLoader.#assertLimit(
                'maxTotalBytes',
                options.archiveLimits.maxTotalBytes,
                totalBytes,
                name
            )
            for (const asset of assets) attachedAssets.push(asset)
            prepared.push({ name, bytes })
        }
        const originalNames = ArchiveEntryPath.unique(
            prepared.map((entry) => entry.name)
        )
        const { entries: expanded, ...expansion } = KicadProjectArchive.expand(
            prepared,
            options.archiveLimits,
            totalBytes
        )
        const candidates = expanded.filter(ProjectLoader.#isDocument)
        if (!candidates.length) {
            throw ProjectLoader.#nothingToLoad(
                expanded,
                expansion.failures,
                options.archiveLimits
            )
        }
        const projectEntries = expanded.filter((entry) =>
            /\.kicad_pro$/iu.test(entry.name)
        )
        const consumed = new Set(candidates)
        return {
            originalCount: count,
            originalNames,
            entries: expanded,
            drawingSheets: new KicadProjectDrawingSheet(
                expanded,
                KicadProjectArchive.read
            ),
            candidates,
            projectEntries,
            companions: expanded.filter((entry) => !consumed.has(entry)),
            entryNames: expanded.map((entry) => entry.name),
            attachedAssets,
            totalBytes,
            ...expansion
        }
    }

    /**
     * Returns whether one entry is a KiCad document. A suffix that KiCad shares
     * with other programs counts only when the file begins like that of KiCad.
     * @param {object} entry Project entry.
     * @returns {boolean} Whether the entry is loaded.
     */
    static #isDocument(entry) {
        const shared = KicadSharedSuffix.has(ParserInput.suffix(entry.name))
        return Parser.supports({
            fileName: entry.name,
            data: shared
                ? KicadProjectArchive.start(
                      entry,
                      KicadSharedSuffix.sampleLength
                  )
                : ''
        })
    }

    /**
     * Explains why a project holds nothing to load. An archive that could not
     * be read or opened is the reason before a missing document is.
     * @param {object[]} entries Expanded entries.
     * @param {ToolkitError[]} failures Reasons of unreadable archives.
     * @param {Record<string, number>} limits Archive limits.
     * @returns {ToolkitError} Typed failure.
     */
    static #nothingToLoad(entries, failures, limits) {
        if (failures.length) {
            const { message, ...fields } = failures[0].toJSON()
            const diagnostics = failures.map((error) =>
                ProjectLoader.#failure(error, error.source)
            )
            return new ToolkitError(message, {
                ...fields,
                details: { ...fields.details, diagnostics }
            })
        }
        return (
            KicadProjectArchive.closedArchive(entries, limits) ||
            ProjectLoader.#error(
                'KiCad project contains no supported document entries.',
                'ERR_FORMAT_UNSUPPORTED',
                'unsupported'
            )
        )
    }

    /**
     * Describes why one file of the project could not be read.
     * @param {ToolkitError} error Typed failure.
     * @param {string} source File name.
     * @param {'error' | 'warning'} [severity] Diagnostic severity.
     * @returns {object} Diagnostic row.
     */
    static #failure(error, source, severity = 'error') {
        return ToolkitDiagnostic.create({
            code: error.code,
            severity,
            message: error.message,
            source,
            details: { category: error.category, format: error.format }
        })
    }

    /** @param {object} classified Classified entries. @param {object} options Options. @param {unknown} sourceReference Source. @returns {object} Project. */
    static #build(classified, options, sourceReference) {
        const reading = new KicadProjectReading(
            classified.candidates,
            options.firstDocument
        )
        for (const entry of reading.entries) {
            ProjectLoader.#assertNotCancelled(options.signal)
            ProjectLoader.#parseCandidate(
                entry,
                classified,
                options,
                sourceReference,
                reading
            )
        }
        return ProjectLoader.#finish(classified, options, reading)
    }

    /**
     * Joins what was read with the archives that could not be read, which come
     * first.
     * @param {object} classified Classified entries.
     * @param {KicadProjectReading} reading Documents of the project.
     * @returns {{ documents: object[], diagnostics: object[], failureCount: number }} Build state.
     */
    static #buildState({ failures }, reading) {
        return {
            documents: reading.documents,
            diagnostics: [
                ...failures.map((error) =>
                    ProjectLoader.#failure(error, error.source)
                ),
                ...reading.diagnostics
            ],
            failureCount: failures.length + reading.failureCount
        }
    }

    /**
     * Parses one candidate with deterministic partial-success behavior.
     * @param {object} entry Candidate entry.
     * @param {object} classified Classified entries.
     * @param {object} options Options.
     * @param {unknown} sourceReference Original caller entries.
     * @param {KicadProjectReading} reading Documents of the project so far.
     * @returns {void}
     */
    static #parseCandidate(
        entry,
        classified,
        options,
        sourceReference,
        reading
    ) {
        ProjectLoader.#assertNotCancelled(options.signal)
        try {
            const request = ProjectLoader.#documentRequest(
                entry.name,
                options,
                sourceReference,
                WorkProgress.part(KicadLoadEstimate.unpacking(entry), () =>
                    KicadProjectArchive.read(entry)
                ),
                ProjectLoader.#modelAssetNames(classified),
                ProjectLoader.#projectRoot(
                    entry.name,
                    classified.projectEntries
                )
            )
            request.drawingSheets = classified.drawingSheets
            const document = WorkProgress.part(1, () =>
                KicadDocumentBuilder.build(
                    request,
                    null,
                    reading.observer(entry)
                )
            )
            reading.add(entry, document)
        } catch (error) {
            reading.fail(
                entry,
                ProjectLoader.#failure(
                    ProjectLoader.#loadError(error, entry.name),
                    entry.name
                )
            )
        }
        reading.assertViewer()
    }

    /**
     * Materializes one canonical project after candidate parsing completes.
     * @param {object} classified Classified entries.
     * @param {object} options Options.
     * @param {KicadProjectReading} reading Documents of the project.
     * @returns {object} Project result.
     */
    static #finish(classified, options, reading) {
        const state = ProjectLoader.#buildState(classified, reading)
        if (!state.documents.length) {
            throw ProjectLoader.#nothingLoaded(state)
        }
        const companionAssets = ToolkitAsset.prepareAll(
            classified.companions.map((entry) =>
                ProjectLoader.#companion(entry, options.decodeAssets, state)
            ),
            { mode: options.decodeAssets }
        )
        const assets = [...classified.attachedAssets, ...companionAssets]
        const name =
            classified.projectEntries[0]?.name ||
            state.documents[0]?.source?.fileName ||
            'kicad-project'
        const extension = ProjectLoader.#extension(
            classified,
            options,
            state.documents,
            name
        )
        return ProjectResult.create({
            source: { format: 'kicad', entryNames: classified.originalNames },
            documents: state.documents,
            project: {
                name,
                format: 'kicad',
                relationships: []
            },
            extensions: extension ? { kicad: extension } : {},
            assets,
            diagnostics: state.diagnostics,
            statistics: {
                entryCount: classified.originalCount,
                candidateCount: classified.candidates.length,
                failureCount: state.failureCount,
                totalBytes: classified.totalBytes,
                inputEntryCount: classified.originalCount,
                expandedEntryCount: classified.entries.length,
                expandedBytes: classified.expandedBytes,
                parsedEntryCount: state.documents.length,
                documentCount: state.documents.length,
                assetCount: assets.length,
                byteLength: classified.totalBytes
            }
        })
    }

    /**
     * Explains why not one document opened, with a row for every file.
     * @param {{ diagnostics: object[], failureCount: number }} state Build state.
     * @returns {ToolkitError} Typed failure.
     */
    static #nothingLoaded({ diagnostics, failureCount }) {
        const damaged = diagnostics.every(
            (row) => row.code === 'ERR_ARCHIVE_INVALID'
        )
        return ProjectLoader.#error(
            damaged
                ? diagnostics[0].message
                : 'KiCad project could not parse any supported document entries.',
            damaged ? 'ERR_ARCHIVE_INVALID' : 'ERR_KICAD_PROJECT',
            damaged ? 'validation' : 'parse',
            damaged ? diagnostics[0].source : '',
            { failureCount, diagnostics }
        )
    }

    /**
     * Describes one entry that is no document. Its bytes are only unpacked when
     * they are asked for, and a damaged one costs no document.
     * @param {object} entry Companion entry.
     * @param {'none' | 'metadata' | 'full'} mode Decode mode.
     * @param {{ diagnostics: object[] }} state Build state.
     * @returns {object} Asset fields.
     */
    static #companion(entry, mode, state) {
        const asset = { name: entry.name, kind: 'companion' }
        if (!entry.packed) return { ...asset, data: entry.bytes }
        const byteLength = entry.packed.member.uncompressedSize
        if (mode !== 'full') return { ...asset, data: null, byteLength }
        try {
            return { ...asset, data: KicadProjectArchive.read(entry) }
        } catch (error) {
            state.diagnostics.push(
                ProjectLoader.#failure(error, entry.name, 'warning')
            )
            return { ...asset, data: null, byteLength }
        }
    }

    /** @param {object} classified Classified entries. @returns {string[]} Exact model asset names. */
    static #modelAssetNames(classified) {
        return [
            ...new Set([
                ...classified.companions.map((entry) => entry.name),
                ...classified.attachedAssets.map((asset) => asset.name)
            ])
        ]
    }

    /**
     * Returns the nearest owning `.kicad_pro` directory for one document.
     * @param {string} fileName Document path.
     * @param {object[]} projectEntries Project metadata entries.
     * @returns {string | null} Canonical project root or null.
     */
    static #projectRoot(fileName, projectEntries) {
        const normalizedName = String(fileName).replaceAll('\\', '/')
        const roots = projectEntries
            .map((entry) =>
                String(entry.name)
                    .replaceAll('\\', '/')
                    .split('/')
                    .slice(0, -1)
                    .join('/')
            )
            .filter(
                (root) =>
                    !root ||
                    normalizedName === root ||
                    normalizedName.startsWith(`${root}/`)
            )
            .sort((left, right) => right.length - left.length)
        return roots.length ? roots[0] : null
    }

    /** @param {string} fileName Name. @param {object} options Options. @param {unknown} sourceReference Source. @param {Uint8Array} [data] Data. @param {string[]} [modelAssetNames] Model asset names. @param {string | null} [projectRoot] Project root. @returns {object} Request. */
    static #documentRequest(
        fileName,
        options,
        sourceReference,
        data = new Uint8Array(),
        modelAssetNames = [],
        projectRoot = null
    ) {
        return {
            input: { fileName, data, assets: [] },
            sourceReference,
            projectAssetNames: modelAssetNames,
            projectRoot,
            inputOwned: true,
            options: { ...options, worker: false, onProgress: undefined }
        }
    }

    /** @param {object} classified Entries. @param {object} options Options. @param {object[]} documents Documents. @param {string} projectName Project name. @returns {object | null} Extension. */
    static #extension(classified, options, documents, projectName) {
        const none =
            options.extensions === 'none' ||
            (Array.isArray(options.extensions) && !options.extensions.length)
        if (none) return null
        const selected = Array.isArray(options.extensions)
            ? options.extensions
            : ['kicad.entry-order', 'kicad.archive', 'kicad.project-context']
        const includeProject = selected.includes('kicad.project-context')
        const schematicDocuments = documents.filter(
            (document) => document.source?.fileType === 'kicad_sch'
        )
        return {
            $meta: {
                schema: 'ecad-toolkit.extension.v1',
                completeness: Array.isArray(options.extensions)
                    ? 'canonical'
                    : options.extensions,
                included: selected,
                omitted: []
            },
            entryNames: classified.entryNames,
            archiveExpanded: classified.archiveExpanded,
            ...(includeProject
                ? {
                      projectContext: {
                          name: projectName,
                          rootSchematic:
                              schematicDocuments[0]?.source?.fileName || '',
                          pageCount: schematicDocuments.length,
                          netCount: documents.reduce(
                              (count, document) =>
                                  count +
                                  document.model.filter(
                                      (row) => row.type === 'source_net'
                                  ).length,
                              0
                          )
                      }
                  }
                : {})
        }
    }

    /** @param {unknown} value Entries. @returns {Record<string, PropertyDescriptor>} Descriptors. */
    static #entryArray(value) {
        if (!Array.isArray(value)) {
            throw ProjectLoader.#inputError(
                new TypeError('KiCad project entries must be a dense array.')
            )
        }
        let prototype
        let descriptors
        try {
            prototype = Object.getPrototypeOf(value)
            descriptors = Object.getOwnPropertyDescriptors(value)
        } catch {
            throw ProjectLoader.#inputError(
                new TypeError('KiCad project entries could not be inspected.')
            )
        }
        const length = descriptors.length?.value
        if (
            prototype !== Array.prototype ||
            !Number.isSafeInteger(length) ||
            length < 0 ||
            Reflect.ownKeys(descriptors).length !== length + 1
        ) {
            throw ProjectLoader.#inputError(
                new TypeError('KiCad project entries must be a dense array.')
            )
        }
        for (let index = 0; index < length; index += 1) {
            const descriptor = descriptors[String(index)]
            if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
                throw ProjectLoader.#inputError(
                    new TypeError('KiCad project entries require data fields.')
                )
            }
        }
        if (Object.hasOwn(descriptors, Symbol.iterator)) {
            throw ProjectLoader.#inputError(
                new TypeError('KiCad project entries use standard iteration.')
            )
        }
        return descriptors
    }

    /** @param {string | string[]} extensions Extensions. @returns {void} */
    static #assertExtensions(extensions) {
        if (!Array.isArray(extensions)) return
        const unknown = extensions.find((id) => !EXTENSION_IDS.has(id))
        if (!unknown) return
        throw ProjectLoader.#error(
            `KiCad project extension is unavailable: ${unknown}.`,
            'ERR_CAPABILITY_UNAVAILABLE',
            'unsupported',
            '',
            { extensions }
        )
    }

    /** @param {string} limit Limit. @param {number} maximum Maximum. @param {number} actual Actual. @param {string} [source] Source. @returns {void} */
    static #assertLimit(limit, maximum, actual, source = '') {
        if (actual <= maximum) return
        throw ProjectLoader.#limitError(limit, maximum, actual, source)
    }

    /** @param {string} limit Limit. @param {number} maximum Maximum. @param {number} actual Actual. @param {string} source Source. @returns {ToolkitError} Error. */
    static #limitError(limit, maximum, actual, source) {
        return ProjectLoader.#error(
            `KiCad archive limit exceeded: ${limit}.`,
            'ERR_ARCHIVE_LIMIT_EXCEEDED',
            'validation',
            source,
            { limit, maximum, actual }
        )
    }

    /** @param {object} options Options. @param {object} fields Fields. @param {object | null} [previous] Previous. @returns {object | null} Row. */
    static #progress(options, fields, previous = null) {
        if (!options.onProgress) return previous
        const row = ToolkitProgress.create(fields, previous)
        options.onProgress(row)
        return row
    }

    /** @returns {Promise<void>} Host turn. */
    static async #yieldTurn() {
        await new Promise((resolve) => setTimeout(resolve, 0))
    }

    /** @param {unknown} signal Signal. @returns {boolean} State. */
    static #signalState(signal) {
        if (!ABORTED_GETTER) throw new TypeError('AbortSignal is unavailable.')
        try {
            return Boolean(Reflect.apply(ABORTED_GETTER, signal, []))
        } catch {
            throw new TypeError('KiCad signal must be an AbortSignal.')
        }
    }

    /** @param {unknown} signal Signal. @returns {void} */
    static #assertNotCancelled(signal) {
        if (signal === undefined || signal === null) return
        if (!ProjectLoader.#signalState(signal)) return
        throw ProjectLoader.#error(
            'KiCad project loading was cancelled.',
            'ERR_CANCELLED',
            'cancelled'
        )
    }

    /** @param {unknown} error Failure. @param {string} [source] Source. @returns {ToolkitError} Error. */
    static #inputError(error, source = '') {
        if (ToolkitError.trustedRecord(error)) return error
        return ToolkitError.from(error, {
            code: 'ERR_PROJECT_INPUT',
            category: 'validation',
            format: 'kicad',
            source
        })
    }

    /** @param {unknown} error Failure. @param {string} [source] Source. @returns {ToolkitError} Error. */
    static #loadError(error, source = '') {
        if (ToolkitError.trustedRecord(error)) return error
        return ToolkitError.from(error, {
            code: 'ERR_KICAD_PROJECT',
            category: 'parse',
            format: 'kicad',
            source
        })
    }

    /** @param {string} message Message. @param {string} code Code. @param {string} category Category. @param {string} [source] Source. @param {object} [details] Details. @returns {ToolkitError} Error. */
    static #error(message, code, category, source = '', details = {}) {
        return new ToolkitError(message, {
            code,
            category,
            format: 'kicad',
            source,
            details
        })
    }
}

Object.freeze(ProjectLoader.prototype)
Object.freeze(ProjectLoader)
