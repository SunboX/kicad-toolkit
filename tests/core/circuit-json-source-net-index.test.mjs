// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonModelAdapterElements } from '../../src/core/circuit-json/CircuitJsonModelAdapterElements.mjs'
import { CircuitJsonSourceNetIndex } from '../../src/core/circuit-json/CircuitJsonSourceNetIndex.mjs'

/**
 * Creates one fake net.
 * @param {string} id Id of the net.
 * @param {string} [name] Name of the net.
 * @returns {object}
 */
function net(id, name) {
    return { type: 'source_net', source_net_id: id, name }
}

test('the net index follows a growing list', () => {
    const elements = [net('net_a', 'A'), { type: 'source_port', name: 'P' }]
    const index = CircuitJsonSourceNetIndex.of(elements)
    assert.equal(index.has('net_a'), true)
    assert.equal(index.has('net_b'), false)
    assert.equal(index.freeName('P'), 'P')
    assert.equal(index.freeName('A'), 'A_2')

    elements.push(net('net_b', ' B '), net('net_c', 'A_2'), net('net_d'))
    assert.equal(CircuitJsonSourceNetIndex.of(elements), index)
    for (const id of ['net_a', 'net_b', 'net_c', 'net_d']) {
        assert.equal(index.has(id), true, id)
    }
    assert.equal(index.freeName('A'), 'A_3')
    assert.equal(index.freeName('B'), 'B_2')
    assert.equal(index.freeName(''), '')
    assert.equal(CircuitJsonSourceNetIndex.of([]).has('net_a'), false)
})

test('a net is appended once and keeps its name apart from others', () => {
    const elements = [net('net_gnd', 'GND')]
    for (const [id, name] of [
        ['net_gnd', 'GND'],
        ['net_1', 'GND'],
        ['net_1', 'other'],
        ['net_2', 'GND'],
        ['net_3', 'VCC']
    ]) {
        CircuitJsonModelAdapterElements.appendMissingSourceNet(
            elements,
            id,
            name
        )
    }
    assert.deepEqual(
        elements.map((element) => [element.source_net_id, element.name]),
        [
            ['net_gnd', 'GND'],
            ['net_1', 'GND_2'],
            ['net_2', 'GND_3'],
            ['net_3', 'VCC']
        ]
    )
})
