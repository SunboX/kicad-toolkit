// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

// Comparing with options directly would set up a new collator for every pair.
const collator = new Intl.Collator(undefined, { numeric: true })

/**
 * Sorts names the way people count, so that `R2` stands before `R10`.
 */
export class KicadNaturalOrder {
    /**
     * Compares two names.
     * @param {unknown} left First name.
     * @param {unknown} right Second name.
     * @returns {number} Negative, zero, or positive like `localeCompare()`.
     */
    static compare(left, right) {
        return collator.compare(String(left), String(right))
    }
}
