// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const KNOWN_SOFTWARE = [
    { pattern: /\btscircuit\b/iu, name: 'tscircuit' },
    { pattern: /^kicad$/iu, name: 'kicad' },
    { pattern: /^altium designer$/iu, name: 'altium' }
]

/**
 * Names the software whose way to count places and angles is known.
 *
 * CircuitJSON does not state how its rows count, but a document names the
 * software that wrote it.
 */
export class CircuitJsonKicadProjectSoftware {
    /**
     * Resolves the known software that wrote a document.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {'tscircuit' | 'kicad' | 'altium' | ''}
     */
    static known(elements) {
        const stated = Utils.softwareName(elements)
        return (
            KNOWN_SOFTWARE.find(({ pattern }) => pattern.test(stated))?.name ||
            ''
        )
    }
}
