// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { Decompress } from 'fzstd'
import { KicadPcmRepositoryIndexBuilder } from './KicadPcmRepositoryIndexBuilder.mjs'
import { SExpressionTree as Tree } from './SExpressionTree.mjs'

const MAX_BYTES = 8 * 1024 * 1024
const MAX_BASE64 = 12 * 1024 * 1024
const REFERENCE = /^kicad-embed:\/\/([^/\\:?\p{Cc}#]+\.kicad_wks)$/iu

/** Resolves a KiCad drawing sheet from the root schematic's embedded files. */
export class KicadEmbeddedWorksheet {
    /**
     * Checks for a drawing sheet link containing only a file name.
     * @param {string} reference Project drawing sheet setting.
     * @returns {boolean}
     */
    static isReference(reference) {
        return typeof reference === 'string' && REFERENCE.test(reference)
    }

    /**
     * Reads only the requested worksheet, without opening any external paths.
     * @param {Array} root Root schematic S-expression.
     * @param {string} reference Project drawing sheet setting.
     * @returns {Uint8Array | null} Verified worksheet bytes or null if unavailable.
     */
    static read(root, reference) {
        if (root?.[0] !== 'kicad_sch' || !this.isReference(reference))
            return null
        const name = REFERENCE.exec(reference)[1]
        const files = Tree.children(root, 'embedded_files')
        if (files.length !== 1) return null
        const matches = Tree.children(files[0], 'file').filter(
            (file) => Tree.child(file, 'name')?.[1] === name
        )
        if (matches.length !== 1) return null
        const file = matches[0]
        if (
            Tree.child(file, 'type')?.[1] !== 'worksheet' ||
            Tree.duplicateChildNames(file).length
        )
            return null
        const checksum = Tree.child(file, 'checksum')?.[1]
        if (
            typeof checksum !== 'string' ||
            !/^(?:[A-F0-9]{32}|[a-f0-9]{64})$/.test(checksum)
        )
            return null
        const data = Tree.child(file, 'data')
        if (data?.[1] !== '|') return null
        const text = this.payload(data, MAX_BASE64)
        if (!text || text.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(text))
            return null
        try {
            const binary = globalThis.atob(text)
            const frame = new Uint8Array(binary.length)
            for (let i = 0; i < frame.length; i++)
                frame[i] = binary.charCodeAt(i)
            const size = this.#frameSize(frame)
            if (!size) return null
            const bytes = new Uint8Array(size)
            let offset = 0
            new Decompress((chunk) => {
                bytes.set(chunk, offset)
                offset += chunk.length
            }).push(frame, true)
            if (offset !== size) return null
            const actual =
                checksum.length === 64
                    ? KicadPcmRepositoryIndexBuilder.sha256Hex(bytes)
                    : this.#murmur128(bytes)
            return checksum === actual ? bytes : null
        } catch {
            return null
        }
    }

    /**
     * Joins KiCad's bar-delimited Base64 lines, preserving legacy inline data.
     * @param {Array | undefined} node Embedded data node.
     * @param {number} [limit] Maximum number of encoded characters.
     * @returns {string}
     */
    static payload(node, limit = Infinity) {
        if (node?.[1] !== '|') return String(node?.[1] ?? '')
        if (node.at(-1) !== '|') return ''
        let length = 0
        for (let i = 2; i < node.length - 1; i++) {
            if (typeof node[i] !== 'string') return ''
            length += node[i].length
            if (length > limit) return ''
        }
        return node.slice(2, -1).join('')
    }

    /**
     * Checks the window and content size before allocating. KiCad writes a single
     * known-size Zstandard frame. Reject extra frames before the decoder sees them.
     * @param {Uint8Array} frame Compressed bytes.
     * @returns {number} Declared output size or zero for unsupported input.
     */
    static #frameSize(frame) {
        const view = new DataView(frame.buffer)
        if (frame.length < 9 || view.getUint32(0, true) !== 0xfd2fb528) return 0
        const flags = frame[4]
        const single = flags & 32
        const code = flags >>> 6
        if (flags & 0x1b || code === 3 || (!single && !code)) return 0
        if (!single) {
            const base = 2 ** (10 + (frame[5] >>> 3))
            if (base + (base / 8) * (frame[5] & 7) > MAX_BYTES) return 0
        }
        let pos = single ? 5 : 6
        const size =
            code === 2
                ? view.getUint32(pos, true)
                : code === 1
                  ? view.getUint16(pos, true) + 256
                  : frame[pos]
        if (!size || size > MAX_BYTES) return 0
        pos += 1 << code
        for (
            let blocks = 0;
            blocks < 1024 && pos + 3 <= frame.length;
            blocks++
        ) {
            const header = view.getUint16(pos, true) | (frame[pos + 2] << 16)
            const type = (header >>> 1) & 3
            const length = header >>> 3
            if (type === 3 || length > 128 * 1024) return 0
            pos += 3 + (type === 1 ? 1 : length)
            if (header & 1)
                return pos + (flags & 4 ? 4 : 0) === frame.length ? size : 0
        }
        return 0
    }

    /**
     * KiCad's MurmurHash3 x64 128 checksum uses seed 0xABBA2345 and rounds
     * a partial final block up to the next four-byte boundary, even when aligned.
     * @param {Uint8Array} bytes Original file data.
     * @returns {string} Pair of uppercase 64-bit hex words.
     */
    static #murmur128(bytes) {
        const view = new DataView(bytes.buffer)
        const c1 = 0x87c37b91114253d5n
        const c2 = 0x4cf5ad432745937fn
        let a = 0xabba2345n
        let b = a
        const end = bytes.length - (bytes.length % 16)
        for (let i = 0; i < end; i += 16) {
            a ^= rotate(view.getBigUint64(i, true) * c1, 31n) * c2
            a = BigInt.asUintN(64, (rotate(a, 27n) + b) * 5n + 0x52dce729n)
            b ^= rotate(view.getBigUint64(i + 8, true) * c2, 33n) * c1
            b = BigInt.asUintN(64, (rotate(b, 31n) + a) * 5n + 0x38495ab5n)
        }
        let length = bytes.length
        if (end < length) {
            length += 4 - (length % 4)
            const tail = new DataView(new ArrayBuffer(16))
            new Uint8Array(tail.buffer).set(bytes.subarray(end))
            if (length % 16 > 8)
                b ^= rotate(tail.getBigUint64(8, true) * c2, 33n) * c1
            if (length % 16)
                a ^= rotate(tail.getBigUint64(0, true) * c1, 31n) * c2
        }
        a ^= BigInt(length)
        b ^= BigInt(length)
        a += b
        b += a
        a = mix(a)
        b = mix(b)
        return [a + b, a + 2n * b]
            .map((word) =>
                BigInt.asUintN(64, word).toString(16).padStart(16, '0')
            )
            .join('')
            .toUpperCase()
    }
}

/** Rotates a checksum word left within 64 bits. */
function rotate(value, count) {
    const word = BigInt.asUintN(64, value)
    return BigInt.asUintN(64, (word << count) | (word >> (64n - count)))
}

/** Finalizes one 64-bit MurmurHash3 word. */
function mix(value) {
    let word = BigInt.asUintN(64, value)
    word = BigInt.asUintN(64, (word ^ (word >> 33n)) * 0xff51afd7ed558ccdn)
    word = BigInt.asUintN(64, (word ^ (word >> 33n)) * 0xc4ceb9fe1a85ec53n)
    return word ^ (word >> 33n)
}
