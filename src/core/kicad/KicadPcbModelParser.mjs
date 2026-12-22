// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { SExpressionTree } from './SExpressionTree.mjs'

const { child, children, hasChild, numberValue } = SExpressionTree

/**
 * Parses the 3D models of footprints.
 */
export class KicadPcbModelParser {
    /**
     * Parses the 3D models of one footprint.
     * @param {Array} footprint Footprint node.
     * @returns {{ path: string, name: string, offset: { x: number, y: number, z: number }, scale: { x: number, y: number, z: number }, rotation: { x: number, y: number, z: number }, visible: boolean }[]}
     */
    static parse(footprint) {
        return children(footprint, 'model').map((modelNode) => {
            const path = String(modelNode?.[1] || '')
            return {
                path,
                name: basename(path),
                offset: parseNestedXyz(modelNode, 'offset', 0),
                scale: parseNestedXyz(modelNode, 'scale', 1),
                rotation: parseNestedXyz(modelNode, 'rotate', 0),
                visible: !hasChild(modelNode, 'hide')
            }
        })
    }
}

/**
 * Reads one nested `(name (xyz ...))` coordinate.
 * @param {Array | undefined} node Parent node.
 * @param {string} name Child node name.
 * @param {number} fallback Fallback coordinate value.
 * @returns {{ x: number, y: number, z: number }}
 */
function parseNestedXyz(node, name, fallback) {
    const xyz = child(child(node, name), 'xyz')
    return {
        x: numberValue(xyz?.[1], fallback),
        y: numberValue(xyz?.[2], fallback),
        z: numberValue(xyz?.[3], fallback)
    }
}

/**
 * Returns a slash-normalized path basename.
 * @param {string} path Path value.
 * @returns {string}
 */
function basename(path) {
    return String(path || '')
        .replace(/\\/g, '/')
        .split('/')
        .at(-1)
}
