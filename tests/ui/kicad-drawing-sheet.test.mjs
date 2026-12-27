// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import assert from 'node:assert/strict'
import test from 'node:test'
import {
    KicadParser,
    KicadPlainSvgRenderer,
    KicadWorksheetParser,
    SchematicSvgRenderer
} from '../../src/extensions.mjs'

/**
 * Builds a sheet with a drawing whose contents are independent of its layout.
 * @param {string} [items] Optional worksheet body.
 * @returns {object} Native document.
 */
function documentWithLayout(items) {
    const source = `(kicad_sch (version 20250114) (paper "A4")
        (title_block (title "Drawing") (company "Company") (rev "B")
            (date "2026-03-01") (comment 1 "Note"))
        (text "Keep" (at 14 60 0) (effects (font (size 1 1))))
        (wire (pts (xy 7 11) (xy 17 11)) (stroke (width 0.1) (type default))))`
    const document = KicadParser.parseArrayBuffer(
        'folder/test.kicad_sch',
        new TextEncoder().encode(source)
    )
    if (items !== undefined) {
        document.schematic.sheet.worksheet = KicadWorksheetParser.parse(
            `(kicad_wks (version 20231118) ${items})`
        )
    }
    return document
}

test('the empty view removes the whole drawing sheet while keeping the paper, grid and unmodified drawing', () => {
    const document = documentWithLayout()
    const render = KicadPlainSvgRenderer.renderSchematic
    const source = render(document)
    assert.match(source, /class="sheet-frame"/u)
    assert.match(source, /class="sheet-zone-label"/u)
    assert.match(source, /class="sheet-title-block"/u)
    const blank = render(document, { drawingSheet: 'empty' })
    assert.doesNotMatch(blank, /class="sheet-(frame|zone|title)/u)
    assert.match(blank, /class="sheet-backdrop"/u)
    assert.match(blank, /class="schematic-grid"/u)
    assert.match(blank, /aria-label="Keep"/u)
    const scene = '<g class="schematic-scene"'
    assert.equal(
        blank.slice(blank.indexOf(scene)),
        source.slice(source.indexOf(scene))
    )
    assert.equal(render(document, { drawingSheet: 'source' }), source)
})

test('custom margins and all four anchors replace the default sheet, including a blank layout', () => {
    const document = documentWithLayout(`
        (setup (left_margin 0) (top_margin 5) (right_margin 3) (bottom_margin 9) (linewidth 0.22))
        (rect (start 0 0 ltcorner) (end 0 0))
        (line (start 8 2 lbcorner) (end 12 3 rtcorner) (linewidth 0.5))
        (line (start 1 0) (end 1 2) (repeat 3) (incrx 40))`)
    const plain = KicadPlainSvgRenderer.renderSchematic(document)
    assert.doesNotMatch(plain, /class="sheet-(frame|zone|title-block)/u)
    assert.match(plain, /class="schematic-worksheet" transform="scale\(10\)"/u)
    assert.match(
        plain,
        /<rect x="0" y="5" width="294" height="196" stroke-width="0.22"/u
    )
    assert.match(
        plain,
        /<line x1="8" y1="199" x2="282" y2="8" stroke-width="0.5"/u
    )
    assert.match(plain, /<line x1="213" y1="201" x2="213" y2="199"/u)
    const empty = KicadPlainSvgRenderer.renderSchematic(document, {
        drawingSheet: 'empty'
    })
    assert.equal(
        empty,
        KicadPlainSvgRenderer.renderSchematic(documentWithLayout(''))
    )
})

test('a worksheet consisting of a zero-length line has no visible items', () => {
    const blank = documentWithLayout('(line (start 0 0) (end 0 0 rbcorner))')
    assert.equal(
        SchematicSvgRenderer.render(blank),
        SchematicSvgRenderer.render(documentWithLayout(''))
    )
})

test('custom labels share title fields and project variables with the drawing, respect page selectors and escape injected values', () => {
    const document = documentWithLayout(`
        (tbtext "\${TITLE} • \${COMPANY} • \${REVISION} • \${ISSUE_DATE}" (pos 10 5))
        (tbtext "%C0 %S/%N %Z %F %P" (pos 10 8))
        (tbtext "\${PROJECTNAME} \${SHEETNAME} \${PROJECT_LABEL}" (pos 10 11))
        (tbtext "First" (pos 10 14) (option page1only))
        (tbtext "Other" (pos 10 14) (option notonpage1))
        (tbtext "Styled" (pos 4 5 ltcorner) (rotate 45) (font bold italic (size 2 3)) (justify center))`)
    const { sheet } = document.schematic
    sheet.projectName = 'Plan'
    sheet.projectParameters = { PROJECT_LABEL: '<unsafe&>' }
    Object.assign(sheet.titleBlock, {
        sheetNumber: '2',
        sheetTotal: '3',
        sheetName: 'Sub',
        sheetPath: '/Main/Sub/'
    })
    const svg = SchematicSvgRenderer.render(document)
    assert.match(svg, /aria-label="Drawing • Company • B • 2026-03-01"/u)
    assert.match(svg, /aria-label="Note 2\/3 A4 test.kicad_sch \/Main\/Sub\/"/u)
    assert.match(svg, /aria-label="Plan Sub &lt;unsafe&amp;&gt;"/u)
    assert.doesNotMatch(svg, /<unsafe|aria-label="First"/u)
    assert.match(svg, /aria-label="Other"/u)
    assert.match(
        svg,
        /aria-label="Styled"[^>]+stroke-width="0.4"[^>]+rotate\(-45 14 15\)/u
    )
    sheet.titleBlock.sheetNumber = '1'
    const first = KicadPlainSvgRenderer.renderSchematic(document, {
        projectParameters: { PROJECT_LABEL: 'New' }
    })
    assert.match(first, /aria-label="Plan Sub New"/u)
    assert.match(first, /aria-label="First"/u)
    assert.doesNotMatch(first, /aria-label="Other"/u)
})

/**
 * Renders a generated label in a single cell, substituting the value at render time.
 * @param {string} text Value from the project.
 * @param {string} size Width and height in millimetres.
 * @param {string} [limits] Optional worksheet constraints.
 * @returns {string} Rendered, rotated label and sheet.
 */
function drawCell(text, size, limits = '') {
    const model = documentWithLayout(`
        (tbtext "\${CELL}" (pos 5 7 ltcorner) (font (size ${size}))
            (justify right) (rotate 45) ${limits})`)
    return KicadPlainSvgRenderer.renderSchematic(model, {
        projectParameters: { CELL: text }
    })
}

test('worksheet cell limits independently shrink expanded text before rotation', () => {
    // At 2 mm the unscaled stroke box rounds to 12 by 3 mm in KiCad.
    const text = 'METER1'
    assert.equal(
        drawCell(text, '2 2', '(maxlen 5)'),
        drawCell(text, '0.8333333333333334 2')
    )
    assert.equal(
        drawCell(text, '2 2', '(maxheight 1)'),
        drawCell(text, '2 0.6666666666666666')
    )
    assert.equal(
        drawCell(text, '2 2', '(maxlen 6) (maxheight 1.5)'),
        drawCell(text, '1 1')
    )
    assert.equal(
        drawCell(text, '2 2', '(maxlen 30) (maxheight 5)'),
        drawCell(text, '2 2')
    )
    assert.equal(
        drawCell(text, '2 2', '(maxlen 0) (maxheight 0)'),
        drawCell(text, '2 2')
    )
})

test('worksheet height includes interline spacing and width uses the longest line', () => {
    const text = 'A\nMETER1'
    assert.equal(
        drawCell(text, '2 2', '(maxlen 6) (maxheight 3)'),
        drawCell(text, '1 1')
    )
})

test('worksheet copies stop at margins and use explicit or implicit label increments', () => {
    const document = documentWithLayout(`
        (tbtext "A" (pos 1 20 ltcorner) (repeat 100) (incry 65))
        (tbtext "9" (pos 30 1) (repeat 3) (incrx 40) (incrlabel 2))
        (tbtext "Copy" (pos 10 1) (repeat 2) (incry 20) (incrlabel 0))
        (line (start 1 0) (end 1 3) (repeat 1000000000) (incrx 40))`)
    const layout = KicadPlainSvgRenderer.renderSchematic(document)
        .split('class="schematic-worksheet"')[1]
        .split('class="schematic-scene"')[0]
    assert.equal((layout.match(/<line /gu) || []).length, 7)
    assert.deepEqual(
        [...layout.matchAll(/aria-label="([^"]*)"/gu)].map((match) => match[1]),
        ['A', 'B', 'C', '9', '11', '13', 'Copy', 'Copy']
    )
})

test('worksheet graphics use local polygon coordinates and centred embedded PNGs', () => {
    const signatureAndHeader = Uint8Array.of(
        137,
        80,
        78,
        71,
        13,
        10,
        26,
        10,
        0,
        0,
        0,
        13,
        73,
        72,
        68,
        82,
        0,
        0,
        0,
        30,
        0,
        0,
        0,
        15
    )
    const base64 = btoa(String.fromCharCode(...signatureAndHeader))
    const hex = Array.from(signatureAndHeader, (value) =>
        value.toString(16).padStart(2, '0')
    ).join(' ')
    const document = documentWithLayout(`
        (polygon (pos 5 5 ltcorner) (rotate 30) (pts (xy 0 0) (xy 1 0) (xy 1 2)))
        (bitmap (pos 2 4 ltcorner) (scale 2) (data "${base64}"))
        (bitmap (pos 2 4 ltcorner) (scale 2) (pngdata (data "${hex}")))`)
    const svg = KicadPlainSvgRenderer.renderSchematic(document)
    assert.match(
        svg,
        /d="M 0 0 L 1 0 L 1 2 Z" transform="translate\(15 15\) rotate\(-30\)"/u
    )
    assert.equal(
        [
            ...svg.matchAll(
                /<image [^>]+x="9.46" y="12.73" width="5.08" height="2.54" href="data:image\/png;base64,/gu
            )
        ].length,
        2
    )
})
