// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { WorkProgress } from 'circuitjson-toolkit/parser'

import { CircuitJsonPcbNetBuilder } from '../core/circuit-json/CircuitJsonPcbNetBuilder.mjs'
import { ParserInput } from './ParserInput.mjs'

/**
 * Keeps the documents of a project while they are read. A viewer can choose
 * one that is read before all others and get its native model while the rest is
 * still missing. The result has the order of the files all the same.
 */
export class KicadProjectReading {
    /** @type {object[]} */
    #candidates

    /** @type {{ select: Function, onNativeModel: Function } | null} */
    #viewer

    /** @type {object | null} */
    #first = null

    /** @type {Map<object, object>} */
    #documents = new Map()

    /** @type {Map<object, object>} */
    #failures = new Map()

    /** @type {{ cause: unknown } | null} */
    #viewerFailure = null

    /**
     * @param {object[]} candidates Entries of the documents.
     * @param {{ select: (fileNames: string[]) => unknown, onNativeModel: (native: object, fileName: string, sourceNets: object[]) => void } | null} [viewer] Normalized `firstDocument` option.
     */
    constructor(candidates, viewer = null) {
        this.#candidates = candidates
        this.#viewer = viewer
        if (!viewer) return

        const name = viewer.select(candidates.map((entry) => entry.name))
        this.#first = candidates.find((entry) => entry.name === name) || null
    }

    /**
     * Validates the `firstDocument` option.
     * @param {unknown} value Option candidate.
     * @returns {{ select: Function, onNativeModel: Function } | null} Both functions, or `null` without the option.
     */
    static viewer(value) {
        if (value === undefined || value === null) return null

        const { select, onNativeModel } = ParserInput.plainFields(
            value,
            'KiCad firstDocument must be a plain object.'
        )
        if (
            typeof select !== 'function' ||
            typeof onNativeModel !== 'function'
        ) {
            throw new TypeError(
                'KiCad firstDocument needs the functions select and onNativeModel.'
            )
        }
        return { select, onNativeModel }
    }

    /**
     * Returns the entries in the order in which they are read.
     * @returns {object[]}
     */
    get entries() {
        return this.#first
            ? [...new Set([this.#first, ...this.#candidates])]
            : this.#candidates
    }

    /**
     * Returns the documents read so far in the order of the files.
     * @returns {object[]}
     */
    get documents() {
        return this.#candidates
            .filter((entry) => this.#documents.has(entry))
            .map((entry) => this.#documents.get(entry))
    }

    /**
     * Returns the messages about all files in their order: those of the
     * documents and the reasons of the unreadable ones.
     * @returns {object[]}
     */
    get diagnostics() {
        return this.#candidates.flatMap((entry) =>
            this.#failures.has(entry)
                ? [this.#failures.get(entry)]
                : this.#documents.get(entry)?.diagnostics || []
        )
    }

    /**
     * Returns the number of unreadable files.
     * @returns {number}
     */
    get failureCount() {
        return this.#failures.size
    }

    /**
     * Returns the function that takes the native model of an entry on its way.
     * @param {object} entry Entry that is read next.
     * @returns {((native: object) => void) | undefined} Nothing for all entries but the chosen one.
     */
    observer(entry) {
        if (entry !== this.#first) return undefined

        return (native) => {
            try {
                // The work of the viewer is no part of the loading.
                WorkProgress.during(null, () =>
                    this.#viewer.onNativeModel(
                        native,
                        entry.name,
                        KicadProjectReading.#sourceNets(native)
                    )
                )
            } catch (cause) {
                // The file itself is fine, so it must not count as unreadable.
                this.#viewerFailure = { cause }
            }
        }
    }

    /**
     * Adds the document of an entry.
     * @param {object} entry Entry.
     * @param {object} document Canonical document.
     * @returns {void}
     */
    add(entry, document) {
        this.#documents.set(entry, document)
    }

    /**
     * Adds the reason why an entry could not be read.
     * @param {object} entry Entry.
     * @param {object} diagnostic Diagnostic row.
     * @returns {void}
     */
    fail(entry, diagnostic) {
        this.#failures.set(entry, diagnostic)
    }

    /**
     * Passes on what a function of the viewer has thrown.
     * @returns {void}
     */
    assertViewer() {
        if (this.#viewerFailure) throw this.#viewerFailure.cause
    }

    /**
     * Returns the rows that the document of a board will have for its nets. A
     * drawing names the nets as the file does, and only these rows tell how the
     * document names them.
     * @param {Record<string, any>} native Native model.
     * @returns {object[]} Nothing for files without a board.
     */
    static #sourceNets(native) {
        const rows = []
        if (native.pcb) CircuitJsonPcbNetBuilder.append(rows, '', native.pcb)
        return rows
    }
}

Object.freeze(KicadProjectReading.prototype)
Object.freeze(KicadProjectReading)
