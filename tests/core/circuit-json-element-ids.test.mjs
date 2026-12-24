// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { CircuitJsonElementIds } from '../../src/core/circuit-json/CircuitJsonElementIds.mjs'

test('ids consist of the scope and the clean parts', () => {
    for (const [scope, parts, id] of [
        ['made_board', ['pcb_via', 12], 'cj_made_board_pcb_via_12'],
        ['Made Board.v2', ['pcb_via', 'F.Cu'], 'cj_made_board_v2_pcb_via_f_cu'],
        ['', ['pcb_via', 0, null, undefined, '', '--'], 'cj_pcb_via_0'],
        ['', [], 'cj'],
        ['a', ['', 'b'], 'cj_a_b'],
        ['b', ['', 'b'], 'cj_b_b'],
        ['a', ['_x_', 'Größe', 'a__b'], 'cj_a_x_gr_e_a_b']
    ]) {
        assert.equal(CircuitJsonElementIds.of(scope, parts), id)
        assert.equal(CircuitJsonElementIds.of(scope, parts), id)
    }
})

test('parts of ids hold small letters, digits, and single underscores', () => {
    for (const [value, part] of [
        ['r1', 'r1'],
        ['a_b_2', 'a_b_2'],
        ['a__b', 'a_b'],
        ['_a', 'a'],
        ['a_', 'a'],
        ['a\n', 'a'],
        ['A', 'a'],
        ['*.Cu', 'cu'],
        ['µ', ''],
        [-1.5, '1_5'],
        [true, 'true'],
        [null, ''],
        [undefined, '']
    ]) {
        assert.equal(CircuitJsonElementIds.part(value), part)
    }
})
