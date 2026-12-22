// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { KicadStrokeFont } from '../../ui/KicadStrokeFont.mjs'
import { BarcodeOutline } from '../barcode/BarcodeOutline.mjs'
import { DataMatrixEncoder } from '../barcode/DataMatrixEncoder.mjs'
import { LinearBarcodeEncoder } from '../barcode/LinearBarcodeEncoder.mjs'
import { MicroQrCodeEncoder } from '../barcode/MicroQrCodeEncoder.mjs'
import { QrCodeEncoder } from '../barcode/QrCodeEncoder.mjs'
import { KicadStrokeOutline } from './KicadStrokeOutline.mjs'

/** Free space between a code and its text in millimeters. */
const TEXT_DISTANCE = 1

/** Width of the pen as a share of the height of the text. */
const PEN = 0.125

/** Smallest frame around a code that is cut out, as a share of its size. */
const FRAME = 0.1

/**
 * Wraps the modules of a code with one row.
 * @param {boolean[] | null} modules Modules.
 * @returns {boolean[][] | null}
 */
const oneRow = (modules) => modules && [modules]

const ENCODERS = {
    qr: (text, level) => QrCodeEncoder.encode(text, level),
    microqr: (text, level) => MicroQrCodeEncoder.encode(text, level),
    datamatrix: (text) => DataMatrixEncoder.encode(text),
    code128: (text) => oneRow(LinearBarcodeEncoder.code128(text)),
    code39: (text) => oneRow(LinearBarcodeEncoder.code39(text))
}

/**
 * A point in millimeters, y down.
 * @typedef {{ x: number, y: number }} Point
 */

/**
 * Draws barcodes as KiCad does. Files state only the text of a code.
 */
export class KicadPcbBarcodeGeometry {
    /**
     * Draws a code around the origin, without its rotation and as seen from its
     * own side.
     * @param {{ type: string, text: string, level: string, width: number, height: number, showsText: boolean, textHeight: number, isKnockout: boolean, margins: number[] }} barcode Barcode.
     * @returns {{ areas: Point[][][], strokes: Point[][], strokeWidth: number }} Areas, each with its outline and its holes, and the lines of the text. Nothing is drawn if the kind of code cannot hold the text.
     */
    static draw(barcode) {
        const { type, text, level, width, height } = barcode
        const rows = ENCODERS[type]?.(text, level)
        const strokeWidth = barcode.textHeight * PEN
        if (!rows) return { areas: [], strokes: [], strokeWidth }

        const strokes = barcode.showsText
            ? KicadPcbBarcodeGeometry.#text(
                  text,
                  barcode.textHeight,
                  height / 2 + TEXT_DISTANCE
              )
            : []
        const lines = (count, size) =>
            Array.from(
                { length: count + 1 },
                (_, index) => (index / count - 0.5) * size
            )
        const xs = lines(rows[0].length, width)
        const ys = lines(rows.length, height)
        if (barcode.isKnockout) {
            return {
                areas: KicadPcbBarcodeGeometry.#knockout(
                    rows,
                    xs,
                    ys,
                    strokes,
                    strokeWidth,
                    barcode.margins
                ),
                strokes: [],
                strokeWidth
            }
        }
        return {
            areas: BarcodeOutline.areas(rows, xs, ys),
            strokes,
            strokeWidth
        }
    }

    /**
     * Writes the text below a code, in its middle.
     * @param {string} text Text.
     * @param {number} size Height of the letters.
     * @param {number} top Upper end of the drawn text.
     * @returns {Point[][]}
     */
    static #text(text, size, top) {
        const strokes = KicadStrokeFont.strokeLine(text, {
            x: 0,
            y: 0,
            sizeX: size,
            sizeY: size
        })
        const { minX, minY, maxX } = KicadPcbBarcodeGeometry.#bounds(strokes)
        const x = -(minX + maxX) / 2
        const y = top + (size * PEN) / 2 - minY
        return strokes.map((stroke) =>
            stroke.map((point) => ({ x: point.x + x, y: point.y + y }))
        )
    }

    /**
     * Draws a frame that has the code and its text as holes.
     * @param {boolean[][]} rows Modules.
     * @param {number[]} xs Places of the lines between the columns.
     * @param {number[]} ys Places of the lines between the rows.
     * @param {Point[][]} strokes Lines of the text.
     * @param {number} strokeWidth Width of the lines.
     * @param {number[]} margins Wanted space around the code and its text.
     * @returns {Point[][][]}
     */
    static #knockout(rows, xs, ys, strokes, strokeWidth, margins) {
        const [left, right] = [xs[0], xs.at(-1)]
        const [top, bottom] = [ys[0], ys.at(-1)]
        const smallest =
            Math.ceil(
                Math.min(right - left, bottom - top) * FRAME * 10 - 1e-9
            ) / 10
        const [marginX, marginY] = margins.map((margin) =>
            Math.max(margin, smallest)
        )
        const bounds = KicadPcbBarcodeGeometry.#bounds(strokes)
        const pen = strokeWidth / 2
        // The frame is one more row and column on every side.
        const frameX = [
            Math.min(left, bounds.minX - pen) - marginX,
            ...xs,
            Math.max(right, bounds.maxX + pen) + marginX
        ]
        const frameY = [
            top - marginY,
            ...ys,
            Math.max(bottom, bounds.maxY + pen) + marginY
        ]
        const edge = new Array(rows[0].length + 2).fill(true)
        const areas = BarcodeOutline.areas(
            [
                edge,
                ...rows.map((row) => [
                    true,
                    ...row.map((isDark) => !isDark),
                    true
                ]),
                edge
            ],
            frameX,
            frameY
        )
        const letters = KicadStrokeOutline.trace(strokes, strokeWidth)
        // What is a letter there is a hole here, so both change their direction.
        areas[0].push(...letters.outlines.map((loop) => [...loop].reverse()))
        return [...areas, ...letters.holes.map((loop) => [[...loop].reverse()])]
    }

    /**
     * Computes the bounds of lines.
     * @param {Point[][]} strokes Lines.
     * @returns {{ minX: number, minY: number, maxX: number, maxY: number }}
     */
    static #bounds(strokes) {
        const bounds = {
            minX: Infinity,
            minY: Infinity,
            maxX: -Infinity,
            maxY: -Infinity
        }
        for (const { x, y } of strokes.flat()) {
            bounds.minX = Math.min(bounds.minX, x)
            bounds.minY = Math.min(bounds.minY, y)
            bounds.maxX = Math.max(bounds.maxX, x)
            bounds.maxY = Math.max(bounds.maxY, y)
        }
        return bounds
    }
}
