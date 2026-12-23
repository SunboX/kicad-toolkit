// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonRouteEndpointResolver } from '../../src/core/circuit-json/CircuitJsonRouteEndpointResolver.mjs'
import { KicadFootprintPrimitiveIndex } from '../../src/core/kicad/KicadFootprintPrimitiveIndex.mjs'
import { KicadNaturalOrder } from '../../src/core/kicad/KicadNaturalOrder.mjs'

/**
 * Creates a source of numbers that look random but are the same in every run.
 * @returns {() => number} Numbers from 0 to 1.
 */
function createNumbers() {
    let state = 7
    return () => {
        state = (state * 1_103_515_245 + 12_345) % 2_147_483_648
        return state / 2_147_483_648
    }
}

/**
 * Finds the first port for a route end by asking every port.
 * @param {object[]} ports Port placements.
 * @param {{ x: number, y: number }} point Route end.
 * @param {string} layer Layer of the route.
 * @param {string | undefined} net Net of the route.
 * @returns {object | undefined} Port placement.
 */
function findAmongAll(ports, point, layer, net) {
    return ports.find(
        (port) =>
            !(net && port.sourceNetId && port.sourceNetId !== net) &&
            !(port.layers?.length && !port.layers.includes(layer)) &&
            Math.abs(Number(port.center?.x || 0) - point.x) < 1e-6 &&
            Math.abs(Number(port.center?.y || 0) - point.y) < 1e-6
    )
}

test('the end of a route finds the same port as a search among all ports', () => {
    const next = createNumbers()
    // Few places, so that several ports of other nets and layers share one.
    const place = () =>
        Math.round(next() * 40) / 20 - 1 + (next() < 0.2 ? 0.0863 : 0)
    const ports = Array.from({ length: 900 }, (_, index) => ({
        sourcePortId: `port_${index}`,
        center: { x: place(), y: place() },
        layers: [['top'], ['bottom'], ['top', 'bottom'], []][
            Math.floor(next() * 4)
        ],
        sourceNetId: next() < 0.3 ? undefined : `net_${Math.floor(next() * 5)}`
    }))
    const resolver = new CircuitJsonRouteEndpointResolver(ports)
    let found = 0
    for (let index = 0; index < 4_000; index += 1) {
        // Shifts just inside and just outside of the tolerance.
        const shift = [0, 9e-7, -9e-7, 1.1e-6, -1.1e-6][index % 5]
        const { center } = ports[Math.floor(next() * ports.length)]
        const point = { x: center.x + shift, y: center.y - shift }
        const layer = next() < 0.5 ? 'top' : 'bottom'
        const net = next() < 0.2 ? undefined : `net_${Math.floor(next() * 6)}`
        const expected = findAmongAll(ports, point, layer, net)
        assert.equal(resolver.findPort(point, layer, net), expected)
        if (expected) found += 1
    }
    assert.ok(found > 1_000 && found < 3_900, `${found} ends have a port`)
})

test('a port without a place counts as one at the origin', () => {
    const ports = [
        { sourcePortId: 'a', center: { x: 'unknown', y: 0 } },
        { sourcePortId: 'b' },
        { sourcePortId: 'c', center: { x: '1.5', y: 2 } }
    ]
    const resolver = new CircuitJsonRouteEndpointResolver(ports)

    assert.equal(resolver.findPort({ x: 0, y: 0 }, 'top'), ports[1])
    assert.equal(resolver.findPort({ x: 1.5, y: 2 }, 'top'), ports[2])
    assert.equal(resolver.findPort({ x: 9, y: 9 }, 'top'), undefined)
    assert.deepEqual(
        CircuitJsonRouteEndpointResolver.sourcePortIds([
            ports[1],
            undefined,
            ports[1],
            ports[2]
        ]),
        ['b', 'c']
    )
})

test('a footprint lists its primitives once and in the order of the board', () => {
    const primitives = [
        { id: 'line-0', footprintId: 'part-1' },
        { id: 'line-1', ownerId: 'part-1', footprintId: 'part-2' },
        { id: 'line-2', ownerIndex: 1 },
        { id: 'line-3', ownerId: 'part-1', footprintId: 'part-1' },
        { id: 'line-4' },
        null
    ]
    const index = new KicadFootprintPrimitiveIndex(primitives)
    const names = (id) => index.primitivesOf(id).map((row) => row?.id)

    assert.deepEqual(names('part-1'), ['line-0', 'line-1', 'line-3'])
    assert.deepEqual(names('part-2'), ['line-1'])
    assert.deepEqual(names('1'), ['line-2'])
    assert.deepEqual(names('part-3'), [])
})

test('names are sorted the way people count', () => {
    const names = ['R10', 'R2', 'r1', 'C-1', 'R2A', 'Ä1', '10', '9', '', 'R02']

    assert.deepEqual(
        [...names].sort(KicadNaturalOrder.compare),
        [...names].sort((left, right) =>
            left.localeCompare(right, undefined, { numeric: true })
        )
    )
    assert.ok(KicadNaturalOrder.compare('R2', 'R10') < 0)
    assert.equal(KicadNaturalOrder.compare(7, '7'), 0)
    assert.equal(KicadNaturalOrder.compare(undefined, 'undefined'), 0)
})
