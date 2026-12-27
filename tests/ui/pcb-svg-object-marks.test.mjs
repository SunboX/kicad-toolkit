// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import { KicadParser, KicadPlainSvgRenderer } from '../../src/extensions.mjs'
import { FakeKicadBoard } from '../helpers/FakeKicadBoard.mjs'

const FONT = '(effects (font (size 1 1) (thickness 0.15)))'
const STROKE = '(stroke (width 0.2) (type solid))'
const BOX = '(xy 0 0) (xy 2 0) (xy 2 2) (xy 0 2)'

/**
 * Writes a part that has something on every layer of its side.
 * @param {string} name Reference.
 * @param {'F' | 'B'} face Side.
 * @param {number} x Place.
 * @returns {string} KiCad node.
 */
function part(name, face, x) {
    return `(footprint "Made:Part" (layer "${face}.Cu") (at ${x} 20)
        (property "Reference" "${name}" (at 0 -4) (layer "${face}.SilkS") ${FONT})
        (fp_text user "COPPER" (at 0 6) (layer "${face}.Cu") ${FONT})
        (fp_line (start -2 -2) (end 2 -2) ${STROKE} (layer "${face}.SilkS"))
        (fp_line (start -2 2) (end 2 2) ${STROKE} (layer "${face}.Cu"))
        (fp_poly (pts ${BOX}) ${STROKE} (fill solid) (layer "${face}.Mask"))
        (pad "1" smd rect (at -3 0) (size 1 1) (layers "${face}.Cu" "${face}.Mask"))
        (pad "2" smd custom (at 0 0) (size 0.5 0.5) (layers "${face}.Cu" "${face}.Mask")
            (options (clearance outline) (anchor circle))
            (primitives (gr_poly (pts ${BOX}) (width 0) (fill yes))))
        (pad "3" thru_hole circle (at 3 0) (size 2 2) (drill 1) (layers "*.Cu" "*.Mask")))`
}

/**
 * Writes a filled area.
 * @param {string} layer Layer.
 * @returns {string} KiCad node.
 */
function zone(layer) {
    return `(zone (net 0) (net_name "") (layer "${layer}") (hatch edge 0.5) (fill yes)
        (polygon (pts ${BOX})) (filled_polygon (layer "${layer}") (pts ${BOX})))`
}

/**
 * Writes a barcode with a letter below it.
 * @param {string} layer Layer.
 * @param {number} y Place.
 * @returns {string} KiCad node.
 */
function code(layer, y) {
    return `(barcode (at 60 ${y} 0) (layer "${layer}") (size 7 7) (text "A") (text_height 1) (type qr) (ecc_level L) (hide no) (knockout no))`
}

/**
 * Reads a board with parts on both sides and drawings on every kind of layer.
 * @returns {object} Document model.
 */
function board() {
    const nodes = [
        '(net 0 "")',
        '(net 1 "A")',
        part('T1', 'F', 20),
        part('B1', 'B', 40),
        '(segment (start 10 40) (end 20 40) (width 0.3) (layer "F.Cu") (net 1))',
        '(arc (start 20 40) (mid 21 41) (end 22 40) (width 0.3) (layer "F.Cu") (net 1))',
        '(via (at 22 40) (size 0.8) (drill 0.4) (layers "F.Cu" "B.Cu") (net 1))',
        `(gr_line (start 10 50) (end 20 50) ${STROKE} (layer "F.SilkS"))`,
        `(gr_line (start 10 51) (end 20 51) ${STROKE} (layer "F.Mask"))`,
        `(gr_line (start 10 52) (end 20 52) ${STROKE} (layer "F.Cu"))`,
        `(gr_line (start 10 54) (end 20 54) (stroke (width 0.2) (type dash)) (layer "F.Cu"))`,
        `(gr_rect (start 10 56) (end 20 58) ${STROKE} (fill none) (layer "F.Cu"))`,
        `(gr_circle (center 15 62) (end 17 62) ${STROKE} (fill yes) (layer "F.Cu"))`,
        `(gr_text "NOTE" (at 30 50) (layer "F.SilkS") ${FONT})`,
        `(gr_text "OPEN" (at 30 53) (layer "F.Mask") ${FONT})`,
        `(gr_text "METAL" (at 30 56) (layer "F.Cu") ${FONT})`,
        '(target plus (at 50 50) (size 3) (width 0.2) (layer "F.SilkS"))',
        '(target plus (at 50 60) (size 3) (width 0.2) (layer "F.Cu"))',
        code('F.SilkS', 50),
        code('F.Cu', 60),
        '(point (at 70 50) (size 1) (layer "F.SilkS"))',
        '(image (at 80 50) (layer "F.SilkS") (scale 1) (data ""))',
        // The parser makes two objects of copper that lies open.
        `(gr_poly (pts ${BOX}) ${STROKE} (fill solid) (layers "F.Cu" "F.Mask"))`,
        zone('F.Cu'),
        zone('F.SilkS')
    ]
    return KicadParser.parseArrayBuffer(
        'made.kicad_pcb',
        FakeKicadBoard.bytes(FakeKicadBoard.withNodes(nodes.join('\n')))
    )
}

/**
 * Lists the elements of a drawing with the elements around them.
 * @param {string} svg SVG markup.
 * @returns {{ tag: string, attributes: Record<string, string>, outer: object[] }[]}
 */
function elementsOf(svg) {
    const elements = []
    const outer = []
    for (const [, end, tag, text, empty] of svg.matchAll(
        /<(\/?)([a-z]+)((?:\s[^>]*?)?)(\/?)>/gu
    )) {
        if (end) {
            outer.pop()
            continue
        }
        const element = {
            tag,
            attributes: Object.fromEntries(
                [...text.matchAll(/([\w-]+)="([^"]*)"/gu)].map(
                    ([, name, value]) => [name, value]
                )
            ),
            outer: [...outer]
        }
        elements.push(element)
        if (!empty) outer.push(element)
    }
    return elements
}

/**
 * Draws the made-up board as pages do.
 * @param {'front' | 'back'} side Shown side.
 * @returns {ReturnType<typeof elementsOf>}
 */
function drawn(side) {
    return elementsOf(
        KicadPlainSvgRenderer.renderPcb(board(), {
            side,
            includeOppositeCopper: true,
            joinTracks: true
        })
    )
}

/**
 * Lists the marked elements by the value of one mark.
 * @param {ReturnType<typeof elementsOf>} elements Elements of a drawing.
 * @param {string} mark Name of the attribute.
 * @returns {Record<string, string[]>} Sorted classes by value.
 */
function marked(elements, mark) {
    const classes = {}
    for (const { attributes } of elements) {
        if (!(mark in attributes)) continue
        const value = attributes[mark]
        classes[value] = [...(classes[value] || []), attributes.class].sort()
    }
    return classes
}

const PADS = ['pcb-pad', 'pcb-pad', 'pcb-pad pcb-pad--custom', 'pcb-pad-drill']

/** Verifies that a page finds everything of the parts on one side. */
test('objects of parts state the side of their part in both views', () => {
    const own = [
        'pcb-drawing pcb-drawing--copper',
        'pcb-drawing pcb-drawing--silk',
        'pcb-drawing pcb-drawing--silk',
        'pcb-label',
        'pcb-label',
        ...PADS
    ]
    // Copper drawings and pads show through the board, all else does not.
    const opposite = ['pcb-drawing pcb-drawing--copper', ...PADS]

    assert.deepEqual(marked(drawn('front'), 'data-component-side'), {
        top: own,
        bottom: opposite
    })
    assert.deepEqual(marked(drawn('back'), 'data-component-side'), {
        top: opposite,
        bottom: own
    })
    for (const { attributes } of drawn('front')) {
        assert.equal(
            attributes['data-component-side'],
            { T1: 'top', B1: 'bottom' }[attributes['data-component']],
            attributes.class
        )
    }
})

/** Verifies that copper, pads, and holes are not taken for a drawing. */
test('objects beside the copper state what their layer is for', () => {
    const roles = marked(drawn('front'), 'data-layer-role')

    assert.deepEqual(roles, {
        silkscreen: [
            'pcb-barcode',
            'pcb-drawing pcb-drawing--silk',
            'pcb-drawing pcb-drawing--silk',
            'pcb-drawing pcb-drawing--silk pcb-drawing--zone',
            'pcb-image',
            'pcb-label',
            'pcb-label',
            'pcb-point',
            'pcb-target'
        ],
        'solder-mask': [
            'pcb-drawing pcb-drawing--silk',
            'pcb-drawing pcb-drawing--silk',
            'pcb-drawing pcb-drawing--silk',
            'pcb-label'
        ]
    })
})

/** Verifies that no shape on copper is left without a mark. */
test('shapes that are drawn on copper go with the tracks or the zones', () => {
    for (const side of ['front', 'back']) {
        const elements = drawn(side)
        const copper = elements.filter(
            ({ attributes }) =>
                /copper/u.test(attributes.class) ||
                'data-pcb-objects' in attributes
        )

        assert.deepEqual(marked(copper, 'data-pcb-objects'), {
            tracks: [
                // One of each part, three of the board, a target, a letter.
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper'
            ],
            zones: [
                'pcb-barcode__bars pcb-barcode__bars--copper',
                'pcb-drawing pcb-drawing--copper',
                'pcb-drawing pcb-drawing--copper'
            ]
        })
        assert.ok(
            copper.every(
                ({ attributes }) =>
                    'data-pcb-objects' in attributes &&
                    !('data-layer-role' in attributes)
            )
        )
        // Areas are filled, and nothing else is.
        for (const { attributes } of copper) {
            assert.equal(
                attributes['data-pcb-objects'],
                !attributes.fill || attributes.fill === 'none'
                    ? 'tracks'
                    : 'zones'
            )
        }
    }
})

/** Verifies that no page fades the inner elements of an object once more. */
test('only the outermost element of an object is marked', () => {
    for (const mark of ['data-component-side', 'data-layer-role']) {
        const inner = [...drawn('front'), ...drawn('back')].filter(
            ({ attributes, outer }) =>
                mark in attributes &&
                outer.some((element) => mark in element.attributes)
        )

        assert.deepEqual(inner, [])
    }
})
