// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'

import { KicadSchematicParser } from '../../src/core/kicad/KicadSchematicParser.mjs'

test('placed symbols show the properties that state no hide flag', () => {
    const effects = '(font (size 1.27 1.27))'
    const property = (name, value, hide, hideEffect = '') =>
        `(property "${name}" "${value}" (id 0) (at 20 20 0) ${hide}
            (effects ${effects} ${hideEffect}))`
    const { schematic } = KicadSchematicParser.parse(
        `
        (kicad_sch (version 20231120) (generator eeschema)
            (uuid 10000000-0000-0000-0000-000000000000) (paper "A4")
            (lib_symbols (symbol "Fake:Part"
                (symbol "Part_1_1" (pin passive line (at 0 0 0) (length 2)
                    (name "A" (effects ${effects}))
                    (number "1" (effects ${effects}))))))
            (symbol (lib_id "Fake:Part") (at 20 20 0) (unit 1)
                (uuid 10000000-0000-0000-0000-000000000001)
                ${property('Reference', 'SHOWN_PLAIN', '')}
                ${property('Value', 'SHOWN_NODE', '(hide no)')}
                ${property('First', 'HIDDEN_NODE', '(hide yes)')}
                ${property('Second', 'HIDDEN_TOKEN', '', 'hide')}
                ${property('Third', 'HIDDEN_EFFECT', '', '(hide yes)')}
                ${property('hide', 'SHOWN_NAME', '')}))`,
        { fileName: 'fake.kicad_sch' }
    )

    assert.deepEqual(
        schematic.texts.map((text) => text.text),
        ['SHOWN_PLAIN', 'SHOWN_NODE', 'SHOWN_NAME']
    )
})
