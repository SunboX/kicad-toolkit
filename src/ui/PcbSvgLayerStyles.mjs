// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Returns the base KiCad renderer layer styles.
 * @returns {Record<string, { visible: boolean, fillColor: string, fillOpacity: number, borderColor: string, borderWidth: number | null }>}
 */
export function defaultLayerStyles() {
    return {
        board: {
            visible: true,
            fillColor: '#000000',
            fillOpacity: 1,
            borderColor: '#000000',
            borderWidth: null
        },
        edgeCuts: {
            visible: true,
            fillColor: '#000000',
            fillOpacity: 1,
            borderColor: '#8e929c',
            borderWidth: null
        },
        pads: {
            visible: true,
            fillColor: '#cfd1d4',
            fillOpacity: 1,
            borderColor: '#50545f',
            borderWidth: 0.16
        },
        traces: {
            visible: true,
            fillColor: '#70747d',
            fillOpacity: 1,
            borderColor: '#70747d',
            borderWidth: null
        },
        zones: {
            visible: true,
            fillColor: '#3c3f46',
            fillOpacity: 1,
            borderColor: '#50545f',
            borderWidth: null
        },
        vias: {
            visible: true,
            fillColor: '#70747d',
            fillOpacity: 1,
            borderColor: '#50545f',
            borderWidth: 0.06
        },
        drills: {
            visible: true,
            fillColor: '#000000',
            fillOpacity: 1,
            borderColor: '#50545f',
            borderWidth: null
        },
        keepouts: {
            visible: true,
            fillColor: '#d24646',
            fillOpacity: 0.16,
            borderColor: '#d24646',
            borderWidth: 0.1
        },
        silkscreen: {
            visible: true,
            fillColor: '#aeb3bd',
            fillOpacity: 1,
            borderColor: '#aeb3bd',
            borderWidth: null
        }
    }
}

/**
 * Resolves an automatic or explicit layer stroke width.
 * @param {{ borderWidth?: number | null }} style
 * @param {number} fallback
 * @returns {number}
 */
export function resolveStrokeWidth(style, fallback) {
    if (style.borderWidth === null || style.borderWidth === undefined) {
        return fallback
    }

    return Math.max(Number(style.borderWidth) || 0, 0)
}
