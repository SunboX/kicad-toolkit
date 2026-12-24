// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { SExpressionParser } from '../../src/core/kicad/SExpressionParser.mjs'
import { SExpressionSchema } from '../../src/core/kicad/SExpressionSchema.mjs'
import { SExpressionSerializer } from '../../src/core/kicad/SExpressionSerializer.mjs'
import { SExpressionTree } from '../../src/core/kicad/SExpressionTree.mjs'

test('SExpressionParser parses KiCad atoms, strings, comments, and nested lists', () => {
    const parsed = SExpressionParser.parse(`
        ; Legacy semicolon comments remain supported.
        # KiCad hash comments are line based.
        (root
            (property "Reference" "U1")
            (at -1.5 2 90)
            # Comments may be indented before a list.
            (effects (font (size 1 1) (thickness 0.15)))
        )
    `)

    assert.equal(parsed[0], 'root')
    assert.deepEqual(parsed[1], ['property', 'Reference', 'U1'])
    assert.deepEqual(parsed[2], ['at', -1.5, 2, 90])
    assert.equal(parsed[3][0], 'effects')
})

test('SExpressionParser decodes KiCad quoted string escapes', () => {
    const parsed = SExpressionParser.parse(String.raw`
        (root
            "alert\a backspace\b formfeed\f newline\n return\r tab\t vertical\v"
            "quote\" slash\\ hex\x41 octal\101 unknown\q"
            "empty-hex\xZ"
        )
    `)

    assert.equal(
        parsed[1],
        'alert\u0007 backspace\b formfeed\f newline\n return\r tab\t vertical\v'
    )
    assert.equal(parsed[2], 'quote" slash\\ hexA octalA unknown\\q')
    assert.equal(parsed[3], 'empty-hexxZ')
})

test('SExpressionParser keeps quoted texts that read like numbers', () => {
    const parsed = SExpressionParser.parse(
        '(root "0603" 0603 "1.0" 1.0 "1e3" "0x10" "-5" "12345678901234567890")'
    )

    assert.deepEqual(parsed, [
        'root',
        '0603',
        603,
        '1.0',
        1,
        '1e3',
        '0x10',
        '-5',
        '12345678901234567890'
    ])
})

test('SExpressionParser keeps quoted brackets inside their list', () => {
    const parsed = SExpressionParser.parse('(root (name "(") (name ")") end)')

    assert.deepEqual(parsed, ['root', ['name', '('], ['name', ')'], 'end'])
})

test('SExpressionParser tokenizes KiCad bar tokens separately', () => {
    const parsed = SExpressionParser.parse('(root A|B | C)')

    assert.deepEqual(parsed, ['root', 'A', '|', 'B', '|', 'C'])
})

test('SExpressionParser normalizes KiCad hexadecimal integer atoms', () => {
    const parsed = SExpressionParser.parse('(root 0x1f 0X0A 0x0000_00ff)')

    assert.deepEqual(parsed, ['root', 31, 10, 255])
})

test('SExpressionParser returns opt-in structured parse metadata', () => {
    const source = `
        (board
            (version 20240101)
            (property "Reference" "U1")
            (property "Value" "MCU")
            (layers
                (layer "F.Cu")
                (layer "B.Cu")
            )
            locked
        )
    `

    const parsed = SExpressionParser.parseWithMetadata(source)

    assert.deepEqual(parsed.root, SExpressionParser.parse(source))
    assert.equal(parsed.metadata.rootName, 'board')
    assert.equal(parsed.metadata.tokenCount, 29)
    assert.equal(parsed.metadata.nodeCount, 7)
    assert.equal(parsed.metadata.maxDepth, 3)
    assert.deepEqual(parsed.metadata.childNameCounts, {
        version: 1,
        property: 2,
        layers: 1
    })
    assert.deepEqual(parsed.metadata.duplicateChildNames, ['property'])
    assert.deepEqual(parsed.metadata.scalarTypeCounts, {
        string: 14,
        number: 1
    })
})

test('SExpressionTree describes generic S-expression node structure', () => {
    const parsed = SExpressionParser.parse(`
        (root
            (child "one")
            (child "two")
            (nested (leaf 1))
            2
        )
    `)

    assert.deepEqual(SExpressionTree.childNameCounts(parsed), {
        child: 2,
        nested: 1
    })
    assert.deepEqual(SExpressionTree.duplicateChildNames(parsed), ['child'])
    assert.deepEqual(SExpressionTree.describe(parsed), {
        rootName: 'root',
        nodeCount: 5,
        maxDepth: 3,
        childNameCounts: {
            child: 2,
            nested: 1
        },
        duplicateChildNames: ['child'],
        scalarTypeCounts: {
            string: 7,
            number: 2
        }
    })
})

test('SExpressionTree reads nested KiCad list values predictably', () => {
    const parsed = SExpressionParser.parse(`
        (root
            (enabled yes)
            (disabled no)
            (layer 31 "B.Cu" signal "Back copper")
            (point (xy 1.25 -2.5))
            (color 255 128 0 0.5)
            (property "Sheet" "Main")
            (property "Revision" "A")
        )
    `)

    assert.equal(SExpressionTree.nodeName(parsed), 'root')
    assert.equal(SExpressionTree.booleanValue('yes', false), true)
    assert.equal(SExpressionTree.booleanValue('no', true), false)
    assert.equal(
        SExpressionTree.textValue(SExpressionTree.child(parsed, 'enabled')),
        'yes'
    )
    assert.equal(SExpressionTree.numberValue(2.5, 0), 2.5)
    assert.deepEqual(
        SExpressionTree.vec2(SExpressionTree.child(parsed, 'point')),
        {
            x: 1.25,
            y: -2.5
        }
    )
    assert.deepEqual(
        SExpressionTree.color(SExpressionTree.child(parsed, 'color')),
        {
            r: 1,
            g: 128 / 255,
            b: 0,
            a: 0.5
        }
    )
    assert.deepEqual(
        SExpressionTree.properties(parsed),
        new Map([
            ['Sheet', 'Main'],
            ['Revision', 'A']
        ])
    )
    assert.deepEqual(SExpressionTree.children(parsed, ['layer', 'missing']), [
        ['layer', 31, 'B.Cu', 'signal', 'Back copper']
    ])
})

test('SExpressionTree reads properties through case-insensitive lookup helpers', () => {
    const parsed = SExpressionParser.parse(`
        (root
            (property "Manufacturer" "Fake Parts")
            (property "VALUE" "10k")
        )
    `)

    assert.equal(
        SExpressionTree.propertyValue(parsed, 'value', '', {
            caseInsensitive: true
        }),
        '10k'
    )
    assert.equal(
        SExpressionTree.propertyValue(parsed, 'value', 'missing'),
        'missing'
    )
    assert.deepEqual(
        SExpressionTree.caseInsensitiveProperties(parsed).get('manufacturer'),
        {
            key: 'Manufacturer',
            value: 'Fake Parts'
        }
    )
})

test('SExpressionSchema maps common node fields and reports unknown children', () => {
    const parsed = SExpressionParser.parse(`
        (pad "1" smd rect
            (locked)
            (size 1.2 2.4)
            (property "Net" "GND")
            (property "Kind" "signal")
            (unknown 42)
        )
    `)
    const result = SExpressionSchema.parse(
        parsed,
        SExpressionSchema.node('pad', [
            SExpressionSchema.positional('number', SExpressionSchema.string()),
            SExpressionSchema.positional('type', SExpressionSchema.string()),
            SExpressionSchema.positional('shape', SExpressionSchema.string()),
            SExpressionSchema.flag('locked'),
            SExpressionSchema.child('size', 'size', SExpressionSchema.vec2()),
            SExpressionSchema.properties('properties')
        ])
    )

    assert.deepEqual(result.value, {
        number: '1',
        type: 'smd',
        shape: 'rect',
        locked: true,
        size: { x: 1.2, y: 2.4 },
        properties: {
            Net: 'GND',
            Kind: 'signal'
        }
    })
    assert.deepEqual(
        result.diagnostics.map((diagnostic) => ({
            severity: diagnostic.severity,
            code: diagnostic.code,
            path: diagnostic.path
        })),
        [
            {
                severity: 'warning',
                code: 'unknown_child',
                path: 'pad.unknown'
            }
        ]
    )
})

test('documents have a line for every entry of a long node', () => {
    const points = Array.from({ length: 500 }, (_, index) => ['xy', index, -1])
    const root = ['root', ['at', 1, 2], ['poly', ['pts', ...points]]]
    const text = SExpressionSerializer.serializeDocument(root)
    const lines = text.trimEnd().split('\n')

    assert.equal(lines[0], '(root (at 1 2) (poly (pts')
    assert.equal(lines.length, points.length + 1)
    assert.deepEqual(SExpressionParser.parse(text), root)
    assert.equal(SExpressionSerializer.serialize(root).includes('\n'), false)
})

test('SExpressionParser separates atoms at every kind of white space', () => {
    const spaces = [
        ' ',
        '\t',
        '\n',
        '\r',
        '\r\n',
        '\v',
        '\f',
        '\u00a0',
        '\u1680',
        '\u2003',
        '\u2028',
        '\u2029',
        '\u3000',
        '\ufeff'
    ]
    for (const space of spaces) {
        assert.deepEqual(
            SExpressionParser.parse(
                `${space}(root${space}a${space}${space}(b${space}2)${space})${space}`
            ),
            ['root', 'a', ['b', 2]],
            JSON.stringify(space)
        )
    }
    // Characters that only look like white space belong to an atom.
    for (const letter of ['\u0000', '\u0085', '\u180e', '\u200b']) {
        assert.deepEqual(
            SExpressionParser.parse(`(root a${letter}b)`),
            ['root', `a${letter}b`],
            JSON.stringify(letter)
        )
    }
})

test('SExpressionParser reads texts with characters of every width', () => {
    for (const letters of ['Ω', 'µ', '電', '😀', 'e\u0301', '\ud83d']) {
        assert.deepEqual(
            SExpressionParser.parse(
                String.raw`(root "${letters}" "a${letters}\"b\x41${letters}" ${letters}1 "" 5 "5")`
            ),
            [
                'root',
                letters,
                `a${letters}"bA${letters}`,
                `${letters}1`,
                '',
                5,
                '5'
            ],
            JSON.stringify(letters)
        )
    }
})

test('SExpressionParser tells numbers from atoms that begin like them', () => {
    const numbers = {
        0: 0,
        '-0': -0,
        '+5': 5,
        '-5': -5,
        '.5': 0.5,
        '-.5': -0.5,
        '5.': 5,
        '007': 7,
        '1e3': 1000,
        '1.5E-3': 0.0015,
        '1e400': Infinity,
        '0x10': 16,
        '-0x1F': -31,
        '0xffff_ffff': 4294967295,
        12345678901234567890: 12345678901234567890
    }
    for (const [atom, number] of Object.entries(numbers)) {
        const parsed = SExpressionParser.parse(`(root ${atom})`)
        assert.ok(Object.is(parsed[1], number), `${atom} as ${parsed[1]}`)
    }
    const atoms = [
        '-',
        '+',
        '.',
        '/',
        ',5',
        '1,5',
        '1_000',
        '5V',
        '5-6',
        '1e',
        '1e+',
        '.e3',
        '0x',
        '0xg',
        'x10',
        '--5',
        '*.Cu',
        'NaN',
        'Infinity',
        '20201017T1200',
        '12345678-1234-1234-1234-123456789abc'
    ]
    for (const atom of atoms) {
        assert.deepEqual(SExpressionParser.parse(`(root ${atom})`), [
            'root',
            atom
        ])
    }
})

test('SExpressionParser ends atoms at brackets, bars, and comments', () => {
    assert.deepEqual(
        SExpressionParser.parse('(root a(b 1)c;rest )\n d|e "f"g)'),
        ['root', 'a', ['b', 1], 'c', 'd', '|', 'e', 'f', 'g']
    )
    assert.deepEqual(SExpressionParser.parse('(root a#1 "#" #2\n 3)'), [
        'root',
        'a#1',
        '#',
        '#2',
        3
    ])
    assert.throws(
        () => SExpressionParser.parse('(root "open)'),
        /Unclosed quoted string/u
    )
    assert.throws(() => SExpressionParser.parse('(root (a)'), /Unclosed/u)
})

test('SExpressionParser reads numbers of any length without rounding', () => {
    for (const atom of [
        '0.1',
        '-0.000001',
        '+12.75',
        '-0.0',
        '123456789012345',
        '-0.12345678901234',
        '1234567890.12345',
        // More digits than a number holds exactly.
        '1234567890123456',
        '9007199254740993',
        '0.1234567890123456789',
        '-98765432.1098765432109'
    ]) {
        const [, value] = SExpressionParser.parse(`(at ${atom})`)
        assert.ok(Object.is(value, Number(atom)), `${atom} as ${value}`)
    }
})

test('SExpressionParser keeps the number of a pad as a text', () => {
    assert.deepEqual(
        SExpressionParser.parse(
            '(part (pad 01 smd 02) (pad -1 smd) (pad (at 1)) (pads 01) (x pad 01))'
        ),
        [
            'part',
            ['pad', '01', 'smd', 2],
            ['pad', '-1', 'smd'],
            ['pad', ['at', 1]],
            ['pads', 1],
            ['x', 'pad', 1]
        ]
    )
})

test('SExpressionParser reads lists of any depth and length', () => {
    const count = 20_000
    const long = SExpressionParser.parse(
        `(pts ${'(xy 1 2)'.repeat(count)} (end) () last)`
    )
    assert.equal(long.length, count + 4)
    assert.deepEqual(long.slice(-4), [['xy', 1, 2], ['end'], [], 'last'])

    let deep = SExpressionParser.parse(
        `${'(a 1 '.repeat(count)}(b)${' 2)'.repeat(count)}`
    )
    for (let depth = 0; depth < count; depth += 1) {
        assert.deepEqual([deep[0], deep[1], deep[3]], ['a', 1, 2])
        deep = deep[2]
    }
    assert.deepEqual(deep, ['b'])
})

test('SExpressionParser names what is wrong with a file', () => {
    for (const [text, message] of [
        ['', 'Expected one S-expression root'],
        ['(a) (b)', 'Expected one S-expression root'],
        ['(a', 'Unclosed S-expression list'],
        ['a (b)', 'Atom found outside list: a'],
        ['(a) 12', 'Atom found outside list: 12'],
        ['(a))', 'Unexpected closing parenthesis'],
        // The missing quote is the reason for all that seems wrong before it.
        ['(a)) "b', 'Unclosed quoted string'],
        ['a (b "c)', 'Unclosed quoted string']
    ]) {
        assert.throws(() => SExpressionParser.parse(text), { message }, text)
    }
})

test('SExpressionParser counts the tokens of a file', () => {
    for (const text of [
        '(a)',
        '(a "b c" (d -1.5 |) ; e (f)\n)',
        '# start\n(pad 1 smd (at 0 0)) ; end'
    ]) {
        const { root, metadata } = SExpressionParser.parseWithMetadata(text)
        assert.deepEqual(root, SExpressionParser.parse(text))
        assert.equal(
            metadata.tokenCount,
            SExpressionParser.tokenize(text).length
        )
    }
})

/**
 * Verifies the functions that read a single token on their own.
 */
test('SExpressionParser reads single strings and atoms', () => {
    for (const [text, index, value, nextIndex] of [
        ['(name "A \\"B\\" \\x43")', 6, 'A "B" C', 20],
        ['"Ω 5"', 0, 'Ω 5', 5],
        ['""', 0, '', 2]
    ]) {
        assert.deepEqual(SExpressionParser.readString(text, index), {
            value,
            nextIndex
        })
    }
    for (const [text, index, value, nextIndex] of [
        ['(at 1.5)', 4, '1.5', 7],
        ['µm "x"', 0, 'µm', 2],
        ['name', 0, 'name', 4]
    ]) {
        assert.deepEqual(SExpressionParser.readAtom(text, index), {
            value,
            nextIndex
        })
    }
    assert.throws(
        () => SExpressionParser.readString('"open', 0),
        /Unclosed quoted string/u
    )
    assert.equal(SExpressionParser.readString.length, 2)
    assert.equal(SExpressionParser.readAtom.length, 2)
})
