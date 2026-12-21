// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadSymbolSettings } from './KicadSymbolSettings.mjs'
import { KicadSymbolUnits } from './KicadSymbolUnits.mjs'
import { SExpressionTree } from './SExpressionTree.mjs'

// KiCad lets an empty field of this kind show what the base symbol states. Any
// other field counts as it is written, even if it is empty.
const MANDATORY_FIELDS = Object.freeze([
    'reference',
    'value',
    'footprint',
    'datasheet',
    'description'
])
const SEARCH_FIELDS = Object.freeze([
    'ki_keywords',
    'ki_fp_filters',
    'ki_description'
])
const PARTICIPATION = Object.freeze([
    'exclude_from_sim',
    'in_bom',
    'on_board',
    'in_pos_files'
])
// Older files write a tilde for an empty field.
const PLAIN_TILDE_VERSION = 20250318
const LISTED_NAMES = 5

/**
 * Resolves symbols of a library that extend another symbol of the same file.
 * KiCad writes only the fields of such a symbol. Its pins, drawing, units, and
 * settings are those of the symbol it extends, which may extend another one
 * itself.
 */
export class KicadSymbolInheritance {
    /**
     * Completes the symbols of a library.
     * @param {Array[]} nodes Symbol nodes of the file.
     * @param {number} version Format version of the file.
     * @returns {{ symbols: { node: Array, baseName: string }[], diagnostics: object[] }} Symbols in file order, each with the name of the symbol it extends or an empty name.
     */
    static resolve(nodes, version) {
        // KiCad keeps the last one of several symbols with the same name.
        const byName = new Map(
            nodes.map((node) => [KicadSymbolInheritance.#name(node), node])
        )
        const problems = new Map()
        const symbols = nodes.map((node) => {
            const baseName = KicadSymbolInheritance.#baseName(node)
            if (!baseName) return { node, baseName }
            const { chain, problem } = KicadSymbolInheritance.#chain(
                node,
                byName
            )
            if (problem) {
                const { key, ...facts } = problem
                const known = problems.get(key) || { ...facts, symbols: [] }
                known.symbols.push(KicadSymbolInheritance.#name(node))
                problems.set(key, known)
            }
            return {
                node: KicadSymbolInheritance.#flatten(chain, version),
                baseName
            }
        })
        return {
            symbols,
            diagnostics: [...problems.values()].map(
                KicadSymbolInheritance.#diagnostic
            )
        }
    }

    /**
     * Returns the name of a symbol without its library. Older files escape the
     * slash in names.
     * @param {unknown} value Library identifier.
     * @returns {string}
     */
    static itemName(value) {
        return String(value ?? '')
            .replaceAll('{slash}', '/')
            .split(':')
            .at(-1)
    }

    /**
     * Returns the name under which other symbols extend a symbol.
     * @param {Array} node Symbol node.
     * @returns {string}
     */
    static #name(node) {
        return KicadSymbolInheritance.itemName(SExpressionTree.textValue(node))
    }

    /**
     * Returns the name of the symbol that a symbol extends.
     * @param {Array} node Symbol node.
     * @returns {string} Empty for a symbol with a drawing of its own.
     */
    static #baseName(node) {
        return KicadSymbolInheritance.itemName(
            SExpressionTree.textValue(SExpressionTree.child(node, 'extends'))
        )
    }

    /**
     * Follows a symbol to the one that holds the drawing. A chain that does not
     * get there ends at the last symbol that the file gives.
     * @param {Array} node Symbol node.
     * @param {Map<string, Array>} byName Symbol nodes by name.
     * @returns {{ chain: Array[], problem?: { key: string, code: string, baseName: string } }} The symbol itself first.
     */
    static #chain(node, byName) {
        const chain = [node]
        for (;;) {
            const baseName = KicadSymbolInheritance.#baseName(chain.at(-1))
            if (!baseName) return { chain }
            const base = byName.get(baseName)
            if (!base) {
                return {
                    chain,
                    problem: {
                        key: 'missing ' + baseName,
                        code: 'kicad.symbol-library.missing-base-symbol',
                        baseName
                    }
                }
            }
            if (chain.includes(base)) {
                // Every way into a circle names the same symbol of it.
                const [first] = chain
                    .slice(chain.indexOf(base))
                    .map(KicadSymbolInheritance.#name)
                    .sort()
                return {
                    chain,
                    problem: {
                        key: 'circle ' + first,
                        code: 'kicad.symbol-library.circular-base-symbols',
                        baseName: first
                    }
                }
            }
            chain.push(base)
        }
    }

    /**
     * Writes a symbol the way it would stand in a file without a base symbol.
     * @param {Array[]} chain The symbol, followed by the symbols it builds on.
     * @param {number} version Format version of the file.
     * @returns {Array} Symbol node without `extends`.
     */
    static #flatten(chain, version) {
        const [node, ...bases] = chain
        if (!bases.length) return node
        const root = chain.at(-1)
        const own = [...PARTICIPATION, 'extends', 'property', 'symbol']
        const drawing = SExpressionTree.children(root).filter(
            (entry) => !own.includes(SExpressionTree.nodeName(entry))
        )
        // The settings of the symbol itself do not count, KiCad reads them from
        // its bases.
        const participation = PARTICIPATION.flatMap((name) => {
            const stated = bases.find((base) =>
                SExpressionTree.hasChild(base, name)
            )
            return stated ? [SExpressionTree.child(stated, name)] : []
        })
        return [
            'symbol',
            node[1],
            ...participation,
            ...KicadSymbolInheritance.#fields(chain, version),
            ...drawing,
            ...KicadSymbolInheritance.#units(root, node)
        ]
    }

    /**
     * Merges the fields of a chain. A field replaces the one of the same name
     * with its place and its look.
     * @param {Array[]} chain The symbol, followed by the symbols it builds on.
     * @param {number} version Format version of the file.
     * @returns {Array[]} Property nodes.
     */
    static #fields(chain, version) {
        const fields = new Map()
        for (const symbol of [...chain].reverse()) {
            for (const field of SExpressionTree.children(symbol, 'property')) {
                const { name, value } = KicadSymbolSettings.nameAndValue(field)
                const lowerName = name.toLowerCase()
                const isMandatory = MANDATORY_FIELDS.includes(lowerName)
                const key = isMandatory ? lowerName : 'own ' + name
                const isEmpty =
                    !value || (value === '~' && version < PLAIN_TILDE_VERSION)
                const inherits = isMandatory || SEARCH_FIELDS.includes(name)
                if (inherits && isEmpty && fields.has(key)) continue
                fields.set(key, field)
            }
        }
        return [...fields.values()]
    }

    /**
     * Returns the nested symbols of the symbol with the drawing under the name
     * of another one, because KiCad expects its name in front of them.
     * @param {Array} root Symbol with the drawing.
     * @param {Array} node Symbol that shows it.
     * @returns {Array[]}
     */
    static #units(root, node) {
        return SExpressionTree.children(root, 'symbol').map((nested) => {
            const place = KicadSymbolUnits.fromName(nested[1])
            const [head, name, ...content] = nested
            return [
                head,
                place
                    ? [
                          KicadSymbolInheritance.#name(node),
                          place.unit,
                          place.convert
                      ].join('_')
                    : name,
                ...content
            ]
        })
    }

    /**
     * Tells which symbols lack their drawing, and why.
     * @param {{ code: string, baseName: string, symbols: string[] }} problem Symbols with the same problem.
     * @returns {{ severity: string, code: string, message: string, details: object }}
     */
    static #diagnostic({ code, baseName, symbols }) {
        const listed = symbols
            .slice(0, LISTED_NAMES)
            .map((name) => `"${name}"`)
            .join(', ')
        const more = symbols.length - LISTED_NAMES
        const subject =
            (symbols.length > 1 ? 'Symbols ' : 'Symbol ') +
            listed +
            (more > 0 ? ` and ${more} more` : '')
        const reason = code.endsWith('missing-base-symbol')
            ? `the base symbol "${baseName}" is not in this library.`
            : `the base symbols around "${baseName}" extend each other in a circle.`
        return {
            severity: 'warning',
            code,
            message: `${subject} cannot be drawn: ${reason}`,
            details: { baseName, symbols }
        }
    }
}

Object.freeze(KicadSymbolInheritance.prototype)
Object.freeze(KicadSymbolInheritance)
