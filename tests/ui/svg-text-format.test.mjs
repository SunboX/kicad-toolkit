// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { SvgTextFormat } from '../../src/ui/SvgTextFormat.mjs'

/**
 * Writes a number the way the drawings always have: with all decimals first,
 * then without the zeros at their end.
 * @param {unknown} value Number, zero if missing.
 * @param {number} digits Most decimals to write.
 * @returns {string}
 */
function written(value, digits) {
    return Number(value || 0)
        .toFixed(digits)
        .replace(/\.?0+$/u, '')
}

test('SvgTextFormat writes numbers without needless zeros', () => {
    const cases = [
        [0, '0'],
        [-0, '0'],
        ['-0', '0'],
        [7, '7'],
        [-7, '-7'],
        // The zeros of whole numbers belong to them.
        [100, '100'],
        [-120300, '-120300'],
        [99.99999, '100'],
        [0.5, '0.5'],
        [1.25, '1.25'],
        [10.0203, '10.0203'],
        [10.02034, '10.0203'],
        [-3.1, '-3.1'],
        ['2.50', '2.5'],
        [undefined, '0'],
        [null, '0'],
        ['', '0'],
        [Number.NaN, '0']
    ]
    for (const [value, text] of cases) {
        assert.equal(SvgTextFormat.number(value, 4), text, String(value))
    }
})

test('SvgTextFormat writes the same numbers as drawings had before', () => {
    const values = [-0, 1e-9, -1e-9, 4e-5, -4e-5, 5e-5, 999.99995, 'x']
    values.push(1e15, 2 ** 53, 123456789 * 2 ** 40, 1e21)
    for (let index = 0; index < 4000; index += 1) {
        // Values of all sizes, whole ones and halves among them.
        const size = 10 ** ((index % 11) - 4)
        const value = Math.sin(index * 12.9898) * size
        values.push(value, Math.round(value), Math.round(value * 2) / 2)
    }
    for (const digits of [1, 3, 4, 6]) {
        for (const value of values) {
            assert.equal(
                SvgTextFormat.number(value, digits),
                written(value, digits),
                `${value} with ${digits} decimals`
            )
        }
    }
})

test('SvgTextFormat escapes texts and attributes', () => {
    const name = `A&B <1> "x" 'y' N$1`
    assert.equal(SvgTextFormat.text(name), `A&amp;B &lt;1&gt; "x" 'y' N$1`)
    assert.equal(
        SvgTextFormat.attribute(name),
        `A&amp;B &lt;1&gt; &quot;x&quot; 'y' N$1`
    )
    assert.equal(
        SvgTextFormat.attribute('only "quotes"'),
        'only &quot;quotes&quot;'
    )
    assert.equal(SvgTextFormat.text('&amp;'), '&amp;amp;')
    for (const method of [SvgTextFormat.text, SvgTextFormat.attribute]) {
        assert.equal(method('plain'), 'plain')
        assert.equal(method(12.5), '12.5')
        assert.equal(method(0), '0')
        assert.equal(method(null), '')
        assert.equal(method(undefined), '')
    }
})
