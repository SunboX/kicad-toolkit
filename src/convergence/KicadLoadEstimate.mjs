// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { ProjectProgress } from 'circuitjson-toolkit/project'

import { ParserInput } from './ParserInput.mjs'

/** Milliseconds that every file takes. */
const FILE_DURATION = 1

/**
 * How long the files of a kind usually take: milliseconds for each byte, and
 * the shares of this time that their steps take. The final check gets the rest.
 */
const KINDS = new Map([
    ['kicad_pcb', { byteDuration: 45e-6, read: 0.53, convert: 0.24 }],
    ['kicad_sch', { byteDuration: 160e-6, read: 0.75, convert: 0.15 }],
    ['kicad_sym', { byteDuration: 60e-6, read: 0.42, convert: 0.38 }]
])
const OTHER_KIND = { byteDuration: 60e-6, read: 0.7, convert: 0.18 }

/** Share of the time that a file takes to be unpacked. */
const UNPACK_SHARE = 0.08

/**
 * Estimates how the loading time of a project is spread over its files and
 * over the steps of a file. Only the proportions matter. They were measured
 * with boards and sheets of up to 70 MB.
 */
export class KicadLoadEstimate {
    /**
     * Prepares the progress of a project.
     * @param {Record<string, any>[]} entries Entries in the order in which they are read.
     * @param {{ documentProgress?: boolean, onProgress?: Function }} options Loader options.
     * @returns {ProjectProgress}
     */
    static progress(entries, { documentProgress, onProgress }) {
        return new ProjectProgress(
            entries.map((entry) => ({
                name: entry.name,
                duration: KicadLoadEstimate.#duration(entry)
            })),
            documentProgress ? onProgress : undefined
        )
    }

    /**
     * Returns the share of the time that a file takes to be unpacked.
     * @param {Record<string, any>} entry Project entry.
     * @returns {number}
     */
    static unpacking(entry) {
        return entry.packed ? UNPACK_SHARE : 0
    }

    /**
     * Returns the shares of the time that the steps of a file take.
     * @param {string} fileName File name.
     * @returns {{ read: number, convert: number }} Shares until the native model is read, and until its CircuitJSON elements are made.
     */
    static steps(fileName) {
        return KINDS.get(ParserInput.suffix(fileName)) ?? OTHER_KIND
    }

    /**
     * Estimates how long a file takes.
     * @param {Record<string, any>} entry Project entry.
     * @returns {number} Milliseconds.
     */
    static #duration(entry) {
        const { byteDuration } = KicadLoadEstimate.steps(entry.name)
        const byteLength =
            entry.packed?.member.uncompressedSize ?? entry.bytes.byteLength

        return FILE_DURATION + byteLength * byteDuration
    }
}

Object.freeze(KicadLoadEstimate.prototype)
Object.freeze(KicadLoadEstimate)
