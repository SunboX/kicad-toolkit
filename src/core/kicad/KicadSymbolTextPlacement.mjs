// SPDX-FileCopyrightText: 2026 André Fiedler
//
// SPDX-License-Identifier: GPL-3.0-or-later

const OPPOSITE_SIDES = Object.freeze({
    left: 'right',
    right: 'left',
    top: 'bottom',
    bottom: 'top'
})
// Sides of a box as an upward text sees them.
const UPWARD_SIDES = Object.freeze({
    left: 'bottom',
    right: 'top',
    top: 'left',
    bottom: 'right'
})

/**
 * Tells how the texts of a library symbol read once the symbol is turned and
 * mirrored on a sheet. KiCad keeps all of them readable, so they read to the
 * right or upwards, whatever happens to the symbol.
 */
export class KicadSymbolTextPlacement {
    /**
     * Returns the direction and the alignment of a text. Its anchor moves with
     * the symbol. Where the text would stand on its head or read from the back,
     * it changes to the other side of the anchor instead.
     * @param {{ at: { rotation: number }, hAlign: string, vAlign: string }} text Text as the library stores it.
     * @param {{ rotation?: number, mirror?: string }} placement Placement of the symbol.
     * @returns {{ rotation: 0 | 90, hAlign: string, vAlign: string }}
     */
    static ofText(text, placement) {
        const { turns, mirror } =
            KicadSymbolTextPlacement.#orientation(placement)
        let { hAlign, vAlign } = text
        let upwards = Boolean(text.at.rotation)

        for (let turn = 0; turn < turns; turn += 1) {
            if (upwards) hAlign = OPPOSITE_SIDES[hAlign] || hAlign
            upwards = !upwards
        }
        if (mirror && upwards === (mirror === 'x')) {
            hAlign = OPPOSITE_SIDES[hAlign] || hAlign
        } else if (mirror) {
            vAlign = OPPOSITE_SIDES[vAlign] || vAlign
        }
        return { rotation: upwards ? 90 : 0, hAlign, vAlign }
    }

    /**
     * Returns the anchor and the direction of the text in a box. It stays on
     * its side of the box as it reads, however the symbol lies.
     * @param {{ at: { rotation: number }, hAlign: string, vAlign: string, margins: { left: number, top: number, right: number, bottom: number } }} box Text box as the library stores it.
     * @param {{ x: number, y: number, width: number, height: number }} frame Frame of the box on the sheet.
     * @param {{ rotation?: number, mirror?: string }} [placement] Placement of the symbol.
     * @returns {{ x: number, y: number, rotation: 0 | 90, hAlign: string, vAlign: string }}
     */
    static inBox(box, frame, placement = {}) {
        const { turns } = KicadSymbolTextPlacement.#orientation(placement)
        const { hAlign, vAlign, margins } = box
        const upwards = Boolean(box.at.rotation) !== (turns % 2 === 1)
        const [across, down] = upwards
            ? [UPWARD_SIDES[vAlign], UPWARD_SIDES[hAlign]]
            : [hAlign, vAlign]
        const right = frame.x + frame.width
        const bottom = frame.y + frame.height
        const columns = {
            left: frame.x + margins.left,
            right: right - margins.right
        }
        const rows = {
            top: frame.y + margins.top,
            bottom: bottom - margins.bottom
        }
        return {
            x: columns[across] ?? (frame.x + right) / 2,
            y: rows[down] ?? (frame.y + bottom) / 2,
            rotation: upwards ? 90 : 0,
            hAlign,
            vAlign
        }
    }

    /**
     * Returns the quarter turns and the mirror axis of a placed symbol. Files
     * can name each mirrored orientation in two ways, because the other axis
     * with half a turn more gives the same drawing. KiCad treats both alike.
     * @param {{ rotation?: number, mirror?: string }} placement Placement of the symbol.
     * @returns {{ turns: number, mirror: '' | 'x' | 'y' }}
     */
    static #orientation({ rotation, mirror }) {
        const turns = ((Math.round((Number(rotation) || 0) / 90) % 4) + 4) % 4
        if (!mirror) return { turns, mirror: '' }
        const turnsWithX = mirror === 'y' ? (turns + 2) % 4 : turns
        return turnsWithX === 2
            ? { turns: 0, mirror: 'y' }
            : { turns: turnsWithX, mirror: 'x' }
    }
}

Object.freeze(KicadSymbolTextPlacement.prototype)
Object.freeze(KicadSymbolTextPlacement)
