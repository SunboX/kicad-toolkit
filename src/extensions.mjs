// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

export * from 'circuitjson-toolkit/extensions'

export { KicadExtensionResolver } from './convergence/KicadExtensionResolver.mjs'
export { KicadProjectDrawingSheet } from './core/kicad/KicadProjectDrawingSheet.mjs'
export { KicadPlainSvgRenderer } from './ui/KicadPlainSvgRenderer.mjs'

export * from './legacy-parser.mjs'
export * from './legacy-renderers.mjs'
export * from './legacy-scene3d.mjs'
export * from './legacy-netlist-query.mjs'
