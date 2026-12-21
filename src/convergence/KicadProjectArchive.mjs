// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Inflate, inflateSync } from 'fflate'
import { ToolkitError } from 'circuitjson-toolkit/parser'
import {
    ArchiveEntryPath,
    ZipArchiveInspector
} from 'circuitjson-toolkit/project'

const DEFLATED = 8
const INFLATE_STEP = 1024
const ARCHIVE_NAME = /\.zip$/iu

/**
 * Puts the files of ZIP archives in place of the archives of a project. The
 * directory of an archive is checked before anything is unpacked, and a file is
 * unpacked only when it is read. A support check therefore unpacks no more than
 * the start of files, and a damaged file does not cost the others.
 */
export class KicadProjectArchive {
    /**
     * Replaces the archives among the entries of a project by their files. An
     * archive inside an archive stays closed.
     * @param {{ name: string, bytes: string | ArrayBuffer | Uint8Array }[]} entries Entries of the caller.
     * @param {Record<string, number>} limits Archive limits.
     * @param {number} totalBytes Bytes of these entries.
     * @returns {{ entries: Record<string, any>[], failures: ToolkitError[], expandedBytes: number, archiveExpanded: boolean }} Files, archives that stay closed, and the reasons of unreadable archives.
     */
    static expand(entries, limits, totalBytes) {
        const names = new Set(entries.map((entry) => entry.name))
        const expanded = []
        const failures = []
        let entryCount = entries.length
        let expandedBytes = 0
        let archiveExpanded = false
        for (const entry of entries) {
            if (!ARCHIVE_NAME.test(entry.name)) {
                expanded.push(entry)
                continue
            }
            try {
                const files = KicadProjectArchive.#files(entry, {
                    archiveName: entry.name,
                    archiveDepth: 1,
                    baseEntryCount: entryCount - 1,
                    baseTotalBytes: totalBytes + expandedBytes,
                    limits
                })
                archiveExpanded = true
                entryCount += files.length - 1
                for (const file of files) {
                    expandedBytes += file.packed.member.uncompressedSize
                    // The unpacked copy beside its archive is the same file.
                    if (names.has(file.name)) continue
                    names.add(file.name)
                    expanded.push(file)
                }
            } catch (error) {
                failures.push(KicadProjectArchive.#failure(error, entry.name))
                expanded.push(entry)
            }
        }
        return { entries: expanded, failures, expandedBytes, archiveExpanded }
    }

    /**
     * Returns the bytes of one project entry and unpacks a file that still lies
     * in its archive.
     * @param {Record<string, any>} entry Project entry.
     * @returns {Uint8Array} File bytes.
     */
    static read(entry) {
        if (!entry.packed) return entry.bytes
        const { member } = entry.packed
        const payload = KicadProjectArchive.#payload(entry)
        try {
            const bytes =
                member.method === DEFLATED
                    ? inflateSync(payload, {
                          out: new Uint8Array(member.uncompressedSize)
                      })
                    : payload.slice()
            ZipArchiveInspector.verifyExtractedBytes(member, bytes)
            return bytes
        } catch (cause) {
            throw new ToolkitError('This file is damaged in its ZIP archive.', {
                code: 'ERR_ARCHIVE_INVALID',
                category: 'validation',
                format: 'kicad',
                source: entry.name,
                cause
            })
        }
    }

    /**
     * Returns the start of one project entry without unpacking the rest.
     * @param {Record<string, any>} entry Project entry.
     * @param {number} length Number of bytes that are needed.
     * @returns {string | ArrayBuffer | Uint8Array} At least these bytes, as far as the file holds them.
     */
    static start(entry, length) {
        if (!entry.packed) return entry.bytes
        const payload = KicadProjectArchive.#payload(entry)
        if (entry.packed.member.method !== DEFLATED) {
            return payload.subarray(0, length)
        }
        const start = new Uint8Array(length)
        let filled = 0
        const inflate = new Inflate((chunk) => {
            const part = chunk.subarray(0, length - filled)
            start.set(part, filled)
            filled += part.byteLength
        })
        try {
            for (
                let offset = 0;
                offset < payload.byteLength && filled < length;
                offset += INFLATE_STEP
            ) {
                inflate.push(payload.subarray(offset, offset + INFLATE_STEP))
            }
        } catch {
            // What was unpacked before the damage still names the format.
        }
        return start.subarray(0, filled)
    }

    /**
     * Describes the first closed archive inside an archive.
     * @param {Record<string, any>[]} entries Expanded entries.
     * @param {Record<string, number>} limits Archive limits.
     * @returns {ToolkitError | null} Reason why its files are missing.
     */
    static closedArchive(entries, limits) {
        const nested = entries.find(
            (entry) => entry.packed && ARCHIVE_NAME.test(entry.name)
        )
        if (!nested) return null
        return new ToolkitError(
            'KiCad archive limit exceeded: maxArchiveDepth.',
            {
                code: 'ERR_ARCHIVE_LIMIT_EXCEEDED',
                category: 'validation',
                format: 'kicad',
                source: nested.name,
                details: {
                    limit: 'maxArchiveDepth',
                    maximum: limits.maxArchiveDepth,
                    actual: 2
                }
            }
        )
    }

    /**
     * Lists the visible files of one archive after its directory was checked.
     * @param {{ name: string, bytes: string | ArrayBuffer | Uint8Array }} archive Archive entry.
     * @param {Record<string, any>} options Inspection options.
     * @returns {Record<string, any>[]} Packed files.
     */
    static #files(archive, options) {
        const report = ZipArchiveInspector.inspect(archive.bytes, options)
        const bytes =
            archive.bytes instanceof Uint8Array
                ? archive.bytes
                : new Uint8Array(archive.bytes)
        const folder = archive.name.replace(ARCHIVE_NAME, '')
        return report.entries
            .filter(
                (member) =>
                    !member.directory &&
                    !KicadProjectArchive.#hidden(member.name)
            )
            .map((member) => ({
                name: ArchiveEntryPath.normalize(`./${folder}/${member.name}`),
                packed: { bytes, member }
            }))
    }

    /** @param {Record<string, any>} entry Packed file. @returns {Uint8Array} Its bytes as stored in the archive. */
    static #payload(entry) {
        const { bytes, member } = entry.packed
        return bytes.subarray(
            member.payloadOffset,
            member.payloadOffset + member.compressedSize
        )
    }

    /** @param {string} name Member path. @returns {boolean} Whether an operating system added it for its own use. */
    static #hidden(name) {
        return name
            .split('/')
            .some((part) => part === '__MACOSX' || part.startsWith('.'))
    }

    /**
     * Names the archive in the reason why it could not be read.
     * @param {unknown} error Inspection failure.
     * @param {string} archiveName Archive name.
     * @returns {ToolkitError} Failure of this archive.
     */
    static #failure(error, archiveName) {
        const reason = ToolkitError.from(error, {
            code: 'ERR_ARCHIVE_INVALID',
            category: 'validation',
            format: 'archive'
        })
        return new ToolkitError(reason.message, {
            code: reason.code,
            category: reason.category,
            format: reason.format,
            source: archiveName,
            details: reason.source
                ? { ...reason.details, entryName: reason.source }
                : reason.details
        })
    }
}

Object.freeze(KicadProjectArchive.prototype)
Object.freeze(KicadProjectArchive)
