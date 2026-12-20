// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser } from '../../src/legacy-parser.mjs'

test('KicadParser names wires after the power symbols on them', () => {
    const nets = netsOf([
        wire(0, 10, 10, 10),
        part('R1', 10, 10),
        power('RAIL', 0, 10),
        wire(0, 30, 10, 30),
        part('R2', 10, 30),
        power('RAIL', 0, 30)
    ])

    assert.deepEqual(nets, {
        RAIL: {
            pins: ['R1.1', 'R2.1'],
            powerPorts: ['#PWR0010.1', '#PWR0030.1'],
            wires: 2
        }
    })
})

test('KicadParser connects pins that meet without a wire', () => {
    const nets = netsOf([
        part('R1', 10, 10),
        power('RAIL', 10, 10),
        part('R2', 10, 30),
        label('label', 'SIGNAL', 10, 30),
        part('R3', 10, 50),
        part('R4', 10, 50),
        part('R5', 10, 70)
    ])

    assert.deepEqual(nets, {
        SIGNAL: { pins: ['R2.1'], powerPorts: [], wires: 0 },
        RAIL: { pins: ['R1.1'], powerPorts: ['#PWR1010.1'], wires: 0 },
        UnknownNet0: { pins: ['R3.1', 'R4.1'], powerPorts: [], wires: 0 }
    })
})

test('KicadParser keeps stacked pins apart that are marked as not connected', () => {
    const nets = netsOf([
        part('R1', 10, 10),
        part('R2', 10, 10),
        '(no_connect (at 10 10))',
        part('U1', 10, 30, { type: 'no_connect' }),
        part('R3', 10, 30)
    ])

    assert.deepEqual(nets, {})
})

test('KicadParser reads the net of a power symbol whose value is hidden', () => {
    const nets = netsOf([
        wire(0, 10, 10, 10),
        part('R1', 10, 10),
        power('RAIL', 0, 10, { hidden: true })
    ])

    assert.deepEqual(nets, {
        RAIL: { pins: ['R1.1'], powerPorts: ['#PWR0010.1'], wires: 1 }
    })
})

test('KicadParser does not name a net after a power flag', () => {
    const nets = netsOf([
        wire(0, 10, 10, 10),
        part('R1', 10, 10),
        power('FLAG', 0, 10, { type: 'power_out' }),
        wire(0, 30, 10, 30),
        part('R2', 10, 30),
        power('FLAG', 0, 30, { type: 'power_out' }),
        power('FLAG', 0, 50, { type: 'power_out' })
    ])

    assert.deepEqual(nets, {
        UnknownNet0: {
            pins: ['R1.1'],
            powerPorts: ['#PWR0010.1'],
            wires: 1
        },
        UnknownNet1: {
            pins: ['R2.1'],
            powerPorts: ['#PWR0030.1'],
            wires: 1
        }
    })
})

test('KicadParser connects hidden power input pins by their name', () => {
    const nets = netsOf([
        part('U1', 10, 10, { type: 'power_in', name: 'RAIL', hidden: true }),
        part('U2', 10, 30, { type: 'power_in', name: 'RAIL' }),
        wire(0, 50, 10, 50),
        part('R1', 10, 50),
        power('RAIL', 0, 50)
    ])

    assert.deepEqual(nets, {
        RAIL: {
            pins: ['U1.1', 'R1.1'],
            powerPorts: ['#PWR0050.1'],
            wires: 1
        }
    })
})

test('KicadParser connects every net that shares one of several names', () => {
    const nets = netsOf([
        wire(0, 10, 10, 10),
        part('R1', 10, 10),
        label('label', 'ALPHA', 0, 10),
        label('label', 'BETA', 5, 10),
        wire(0, 30, 10, 30),
        part('R2', 10, 30),
        label('hierarchical_label', 'BETA', 0, 30)
    ])

    assert.deepEqual(nets, {
        ALPHA: { pins: ['R1.1', 'R2.1'], powerPorts: [], wires: 2 }
    })
})

test('KicadParser picks the strongest of several net names', () => {
    const labels = [
        label('hierarchical_label', 'SHEET_NAME', 1, 10),
        label('label', 'LOCAL_B', 2, 10),
        label('label', 'LOCAL_A', 3, 10),
        power('RAIL', 4, 10),
        label('global_label', 'WIDE_NAME', 5, 10)
    ]
    const names = labels.map((_label, index) =>
        Object.keys(
            netsOf([wire(0, 10, 10, 10), ...labels.slice(0, index + 1)])
        )
    )

    assert.deepEqual(names, [
        ['SHEET_NAME'],
        ['LOCAL_B'],
        ['LOCAL_A'],
        ['RAIL'],
        ['WIDE_NAME']
    ])
})

test('KicadParser connects crossing wires only at a junction', () => {
    const crossing = [
        wire(0, 10, 20, 10),
        wire(10, 0, 10, 20),
        part('R1', 20, 10),
        part('R2', 10, 20)
    ]

    assert.deepEqual(netsOf(crossing), {
        UnknownNet0: { pins: ['R1.1'], powerPorts: [], wires: 1 },
        UnknownNet1: { pins: ['R2.1'], powerPorts: [], wires: 1 }
    })
    assert.deepEqual(netsOf([...crossing, '(junction (at 10 10))']), {
        UnknownNet0: { pins: ['R1.1', 'R2.1'], powerPorts: [], wires: 2 }
    })
})

test('KicadParser leaves power symbols out of the schematic BOM', () => {
    const document = parse([part('R1', 10, 10), power('RAIL', 10, 10)])

    assert.deepEqual(
        document.bom.map((row) => row.designators),
        [['R1']]
    )
    assert.deepEqual(
        document.schematic.components.map((component) => [
            component.designator,
            component.symbolKind
        ]),
        [
            ['R1', ''],
            ['#PWR1010', 'power']
        ]
    )
})

/**
 * Parses a made-up sheet and lists its nets by name.
 * @param {string[]} nodes Sheet contents.
 * @returns {Record<string, { pins: string[], powerPorts: string[], wires: number }>}
 */
function netsOf(nodes) {
    const { schematic } = parse(nodes)
    const designators = new Map(
        schematic.components.map((component) => [
            component.ownerIndex,
            component.designator
        ])
    )
    const pinNames = (pins) =>
        pins.map(
            (pin) => designators.get(pin.ownerIndex) + '.' + pin.designator
        )

    return Object.fromEntries(
        schematic.nets.map((net) => [
            net.name,
            {
                pins: pinNames(net.pins),
                powerPorts: pinNames(net.powerPorts),
                wires: net.segments.length
            }
        ])
    )
}

/**
 * Parses a made-up sheet.
 * @param {string[]} nodes Sheet contents.
 * @returns {object}
 */
function parse(nodes) {
    const source =
        '(kicad_sch (version 20250114) (uuid "made-up") (paper "A4") ' +
        '(lib_symbols ' +
        nodes.flatMap((node) => node.library || []).join(' ') +
        ') ' +
        nodes.map((node) => node.placed || node).join(' ') +
        ')'

    return KicadParser.parseArrayBufferToRendererModel(
        'made-up.kicad_sch',
        new TextEncoder().encode(source).buffer
    )
}

/**
 * Builds a wire.
 * @param {number} x1 Start x.
 * @param {number} y1 Start y.
 * @param {number} x2 End x.
 * @param {number} y2 End y.
 * @returns {string}
 */
function wire(x1, y1, x2, y2) {
    return `(wire (pts (xy ${x1} ${y1}) (xy ${x2} ${y2})))`
}

/**
 * Builds a net label.
 * @param {string} kind KiCad label node name.
 * @param {string} text Net name.
 * @param {number} x Anchor x.
 * @param {number} y Anchor y.
 * @returns {string}
 */
function label(kind, text, x, y) {
    return `(${kind} "${text}" (at ${x} ${y} 0))`
}

/**
 * Builds a part with one pin that connects at its origin.
 * @param {string} reference Reference designator.
 * @param {number} x Pin x.
 * @param {number} y Pin y.
 * @param {{ type?: string, name?: string, hidden?: boolean }} [pin] Pin fields.
 * @returns {{ library: string, placed: string }}
 */
function part(reference, x, y, pin = {}) {
    return symbol('Fake:' + reference, reference, reference, x, y, {
        type: 'passive',
        name: 'A',
        ...pin
    })
}

/**
 * Builds a power symbol that connects at its origin.
 * @param {string} value Net name.
 * @param {number} x Pin x.
 * @param {number} y Pin y.
 * @param {{ type?: string, hidden?: boolean }} [options] Pin type, and whether the value is hidden.
 * @returns {{ library: string, placed: string }}
 */
function power(value, x, y, { type = 'power_in', hidden = false } = {}) {
    const reference = '#PWR' + [x, y].map((n) => String(n).padStart(2, '0'))
    return symbol(
        'power:' + value + type,
        reference.replace(',', ''),
        value,
        x,
        y,
        { type, name: value, flags: '(power)', hiddenValue: hidden }
    )
}

/**
 * Builds one placed symbol with its library entry.
 * @param {string} libraryId Library id.
 * @param {string} reference Reference designator.
 * @param {string} value Symbol value.
 * @param {number} x Symbol x.
 * @param {number} y Symbol y.
 * @param {{ type: string, name: string, hidden?: boolean, flags?: string, hiddenValue?: boolean }} options Pin and symbol fields.
 * @returns {{ library: string, placed: string }}
 */
function symbol(libraryId, reference, value, x, y, options) {
    return {
        library:
            `(symbol "${libraryId}" ${options.flags || ''} ` +
            `(symbol "${libraryId.split(':')[1]}_1_1" ` +
            `(pin ${options.type} line (at 0 0 0) (length 0) ` +
            (options.hidden ? '(hide yes) ' : '') +
            `(name "${options.name}") (number "1"))))`,
        placed:
            `(symbol (lib_id "${libraryId}") (at ${x} ${y} 0) (unit 1) ` +
            `(uuid "${reference}-${x}-${y}") ` +
            `(property "Reference" "${reference}" (at ${x} ${y} 0)) ` +
            `(property "Value" "${value}" (at ${x} ${y} 0) ` +
            `(effects (font (size 1.27 1.27))` +
            (options.hiddenValue ? ' (hide yes)' : '') +
            ')))'
    }
}
