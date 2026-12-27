// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { createHash } from 'node:crypto'

/** Wrap a small test worksheet in a Zstandard frame containing one raw block. */
export function embeddedWorksheet(name, source) {
    const bytes = Buffer.from(source)
    const frame = Buffer.alloc(12 + bytes.length)
    frame.writeUInt32LE(0xfd2fb528, 0)
    frame[4] = 0xa0
    frame.writeUInt32LE(bytes.length, 5)
    frame.writeUIntLE((bytes.length << 3) | 1, 9, 3)
    bytes.copy(frame, 12)
    const data = frame
        .toString('base64')
        .match(/.{1,76}/g)
        .join('\n ')
    const checksum = createHash('sha256').update(bytes).digest('hex')
    return `(embedded_files (file (name ${JSON.stringify(name)}) (type worksheet)
        (data |${data}|) (checksum "${checksum}")))`
}
