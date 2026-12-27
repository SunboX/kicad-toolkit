// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDocument } from 'circuitjson-toolkit'
import {
    DocumentResult,
    ToolkitAsset,
    WorkProgress
} from 'circuitjson-toolkit/parser'

import { KicadParser } from '../core/kicad/KicadParser.mjs'
import { CircuitJsonGeneratedAssetContext } from '../core/circuit-json/CircuitJsonGeneratedAssetContext.mjs'
import { CircuitJsonModelAdapter } from '../core/circuit-json/CircuitJsonModelAdapter.mjs'
import { KicadLoadEstimate } from './KicadLoadEstimate.mjs'
import { KicadViewModel } from './KicadViewModel.mjs'
import { ParserInput } from './ParserInput.mjs'

/** Share of the time of the final check in which the elements get their final form. */
const NORMALIZE_SHARE = 0.15

/** Converts native KiCad parses into canonical CircuitJSON envelopes. */
export class KicadDocumentBuilder {
    /**
     * Runs native parsing and CircuitJSON projection exactly once.
     * @param {Record<string, any>} normalized Normalized request.
     * @param {(native: Record<string, any>) => void} [onNative] Gets the native model before its CircuitJSON elements are made.
     * @returns {object[]} CircuitJSON model.
     */
    static decode(normalized, onNative) {
        const request = [
            normalized.input.fileName,
            normalized.inputOwned === true &&
            normalized.input.data instanceof Uint8Array
                ? normalized.input.data
                : ParserInput.bytes(normalized.input.data),
            {
                modelAssetNames:
                    KicadDocumentBuilder.#modelAssetNames(normalized),
                projectRoot: normalized.projectRoot,
                includeReports: KicadDocumentBuilder.#includesNativeModel(
                    normalized.options
                )
            }
        ]
        const steps = KicadLoadEstimate.steps(normalized.input.fileName)
        const native = WorkProgress.part(
            steps.read,
            () => KicadParser.parseArrayBufferToRendererModel(...request),
            'decode'
        )
        if (native.schematic) normalized.drawingSheets?.apply(native)
        onNative?.(native)
        return WorkProgress.part(
            steps.convert,
            () => CircuitJsonModelAdapter.fromRendererModel(native),
            'adapt'
        )
    }

    /**
     * Collects exact canonical model asset names without retaining payloads.
     * @param {Record<string, any>} normalized Normalized request.
     * @returns {string[]} Unique asset paths.
     */
    static #modelAssetNames(normalized) {
        const inputAssets = ToolkitAsset.prepareAll(normalized.input.assets, {
            mode: 'metadata'
        })
        return [
            ...new Set([
                ...(Array.isArray(normalized.projectAssetNames)
                    ? normalized.projectAssetNames.map(String)
                    : []),
                ...inputAssets.map((asset) => asset.name)
            ])
        ]
    }

    /**
     * Builds one validated document from a normalized request.
     * @param {Record<string, any>} normalized Normalized request.
     * @param {object[] | null} [model] Existing model.
     * @param {(native: Record<string, any>) => void} [onNative] Gets the native model before its CircuitJSON elements are made.
     * @returns {Record<string, any>} Canonical document.
     */
    static build(normalized, model = null, onNative) {
        const decoded =
            model || KicadDocumentBuilder.decode(normalized, onNative)
        return WorkProgress.part(
            1,
            () =>
                KicadDocumentBuilder.fromModel(
                    decoded,
                    normalized.input.fileName,
                    normalized
                ),
            'validate'
        )
    }

    /**
     * Wraps one already parsed CircuitJSON model without reparsing.
     * @param {object[]} model CircuitJSON model.
     * @param {string} fileName Source name.
     * @param {Record<string, any>} normalized Normalized request.
     * @returns {Record<string, any>} Canonical document.
     */
    static fromModel(model, fileName, normalized) {
        const generatedAssets = CircuitJsonGeneratedAssetContext.forModel(model)
        const canonicalModel = WorkProgress.part(NORMALIZE_SHARE, () =>
            CircuitJsonDocument.normalizeModel(
                Array.from(model),
                // Nobody else holds the elements.
                { owned: true }
            )
        )
        const extension = KicadDocumentBuilder.#extension(
            model,
            normalized.options
        )
        const runtime = {
            isTransferred: normalized.options.transferResult === true,
            ...(normalized.options.retainSource === 'reference'
                ? { sourceReference: normalized.sourceReference }
                : {})
        }
        return DocumentResult.createValidatedOwned(
            {
                model: canonicalModel,
                source: {
                    format: 'kicad',
                    fileName,
                    fileType: ParserInput.suffix(fileName)
                },
                extensions: extension ? { kicad: extension } : {},
                assets: [
                    ...ToolkitAsset.prepareAll(normalized.input.assets, {
                        mode: normalized.options.decodeAssets
                    }),
                    ...ToolkitAsset.prepareAll(generatedAssets, {
                        mode: normalized.options.decodeAssets
                    })
                ],
                diagnostics: model?.diagnostics || [],
                statistics: {
                    canonicalElementCount: canonicalModel.length,
                    nativeKind: String(model?.kind || ''),
                    nativeBomRowCount: model?.bom?.length || 0
                }
            },
            runtime
        )
    }

    /**
     * Selects compact or full source-native extension data.
     * @param {object[]} model CircuitJSON model.
     * @param {Record<string, any>} options Common options.
     * @returns {Record<string, any> | null} Extension payload.
     */
    static #extension(model, options) {
        if (
            options.extensions === 'none' ||
            (Array.isArray(options.extensions) && !options.extensions.length)
        ) {
            return null
        }
        const includeNative = KicadDocumentBuilder.#includesNativeModel(options)
        const view =
            !includeNative &&
            Array.isArray(options.extensions) &&
            options.extensions.includes(KicadViewModel.EXTENSION_ID)
                ? KicadViewModel.reduce(
                      KicadDocumentBuilder.#nativeModel(model)
                  )
                : null
        const completeness =
            options.extensions === 'full'
                ? 'full'
                : options.extensions === 'metadata'
                  ? 'metadata'
                  : 'canonical'
        const metadata = {
            $meta: {
                schema: 'ecad-toolkit.extension.v1',
                completeness,
                included: [
                    'kicad.summary',
                    ...(includeNative ? ['kicad.native-model'] : []),
                    ...(view ? [KicadViewModel.EXTENSION_ID] : [])
                ],
                omitted: view?.omitted || []
            },
            kind: String(model?.kind || ''),
            summary: model?.summary || {}
        }
        if (view) return { ...metadata, native: view.native }
        return includeNative
            ? {
                  ...metadata,
                  native: KicadDocumentBuilder.#nativeModel(model)
              }
            : metadata
    }

    /**
     * Checks whether the result keeps the complete native model.
     * @param {Record<string, any> | undefined} options Common options.
     * @returns {boolean}
     */
    static #includesNativeModel(options) {
        return Boolean(
            options?.extensions === 'full' ||
            options?.preserveRaw ||
            (Array.isArray(options?.extensions) &&
                options.extensions.includes('kicad.native-model'))
        )
    }

    /**
     * Copies renderer-compatibility fields off the legacy augmented array.
     * @param {object[]} model Legacy augmented CircuitJSON result.
     * @returns {Record<string, any>} Plain native renderer model.
     */
    static #nativeModel(model) {
        const native = {}
        for (const [name, value] of Object.entries(model)) {
            if (!/^\d+$/u.test(name)) native[name] = value
        }
        return native
    }
}

Object.freeze(KicadDocumentBuilder.prototype)
Object.freeze(KicadDocumentBuilder)
