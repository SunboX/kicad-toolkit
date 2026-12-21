// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

const SAMPLE_LENGTH = 256
// How the files begin that KiCad stores under a suffix of other programs, too.
// A ".lib" is a circuit library or a compiled one elsewhere, a ".net" the
// netlist of any program, and a ".mod" a module description.
const BEGINNINGS = new Map([
    ['net', /^\uFEFF?\s*\(\s*export\b/u],
    ['cmp', /^\uFEFF?\s*\(/u],
    ['lib', /^\uFEFF?\s*EESchema-LIBRARY\b/iu],
    ['dcm', /^\uFEFF?\s*EESchema-DOCLIB\b/iu],
    ['mod', /^\uFEFF?\s*(?:PCBNEW-LibModule\b|\$MODULE\s|\(\s*module\b)/iu]
])

/** Tells KiCad files from others that share their suffix by how they begin. */
export class KicadSharedSuffix {
    /**
     * Returns how much of a file is needed to recognize it.
     * @returns {number} Length of the start in characters or bytes.
     */
    static get sampleLength() {
        return SAMPLE_LENGTH
    }

    /**
     * Returns whether other programs use a suffix as well.
     * @param {string} suffix Lowercase suffix without its dot.
     * @returns {boolean} Whether the suffix alone does not name the format.
     */
    static has(suffix) {
        return BEGINNINGS.has(suffix)
    }

    /**
     * Returns whether a file with a shared suffix begins like that of KiCad.
     * @param {string} suffix Lowercase suffix without its dot.
     * @param {string} text File text or its start.
     * @returns {boolean} Whether KiCad wrote the file.
     */
    static matches(suffix, text) {
        return Boolean(BEGINNINGS.get(suffix)?.test(text))
    }
}

Object.freeze(KicadSharedSuffix.prototype)
Object.freeze(KicadSharedSuffix)
