// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbModelPlacement as Placement } from './CircuitJsonKicadProjectPcbModelPlacement.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'
import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { KicadModelUnit } from './KicadModelUnit.mjs'

/**
 * Builds KiCad footprint 3D model nodes from CircuitJSON CAD components.
 */
export class CircuitJsonKicadProjectPcbModelBuilder {
    /**
     * Builds model nodes for one footprint row.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {Array[]}
     */
    static modelNodes(context, row) {
        const cadComponents =
            CircuitJsonKicadProjectPcbModelBuilder.#cadComponents(context, row)
        const metadataModels =
            CircuitJsonKicadProjectPcbModelBuilder.#metadataModelNodes(
                context,
                row
            )

        if (cadComponents.length) {
            return [
                ...metadataModels,
                ...cadComponents
                    .map((cadComponent) =>
                        CircuitJsonKicadProjectPcbModelBuilder.#cadModelNode(
                            context,
                            row,
                            cadComponent
                        )
                    )
                    .filter(Boolean)
            ]
        }

        if (CircuitJsonKicadProjectPcbModelBuilder.#hasCadComponents(context)) {
            return metadataModels
        }

        return [
            ...metadataModels,
            ...CircuitJsonKicadProjectPcbModelBuilder.#fallbackModelNodes(
                context
            )
        ]
    }

    /**
     * Builds model nodes from footprint metadata.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {Array[]}
     */
    static #metadataModelNodes(context, row) {
        return Metadata.footprintModels(row)
            .map((model) =>
                CircuitJsonKicadProjectPcbModelBuilder.#metadataModelNode(
                    context,
                    model
                )
            )
            .filter(Boolean)
    }

    /**
     * Builds one model node from footprint metadata.
     * @param {object} context Export context.
     * @param {object} model Model metadata row.
     * @returns {Array | null}
     */
    static #metadataModelNode(context, model) {
        const sourcePath = Utils.text(
            model.sourcePath || model.path || model.name
        )
        if (!sourcePath) return null
        const modelFile =
            CircuitJsonKicadProjectPcbModelBuilder.#modelFileForSource(
                context.modelFiles,
                sourcePath
            )
        const path = modelFile
            ? CircuitJsonKicadProjectPcbModelBuilder.#resolvedModelPath(
                  context,
                  modelFile
              )
            : sourcePath

        return CircuitJsonKicadProjectPcbModelBuilder.#modelNode({
            path,
            offset: CircuitJsonKicadProjectPcbModelBuilder.#point3(
                model.offset
            ),
            scale: CircuitJsonKicadProjectPcbModelBuilder.#scaleObject(
                model.scale
            ),
            rotate: CircuitJsonKicadProjectPcbModelBuilder.#rotationObject(
                model.rotate || model.rotation
            )
        })
    }

    /**
     * Builds legacy model nodes from caller-supplied project model files.
     * @param {object} context Export context.
     * @returns {Array[]}
     */
    static #fallbackModelNodes(context) {
        return (context.modelFiles || []).map((model) =>
            CircuitJsonKicadProjectPcbModelBuilder.#modelNode({
                path: CircuitJsonKicadProjectPcbModelBuilder.#resolvedModelPath(
                    context,
                    model
                )
            })
        )
    }

    /**
     * Builds one model node from a CAD component row.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @param {object} cadComponent CAD component row.
     * @returns {Array | null}
     */
    static #cadModelNode(context, row, cadComponent) {
        const sourcePath =
            CircuitJsonKicadProjectPcbModelBuilder.#modelSourcePath(
                cadComponent
            )
        if (!sourcePath) return null
        const modelFile =
            CircuitJsonKicadProjectPcbModelBuilder.#modelFileForSource(
                context.modelFiles,
                sourcePath
            )
        const modelPath = modelFile
            ? CircuitJsonKicadProjectPcbModelBuilder.#resolvedModelPath(
                  context,
                  modelFile
              )
            : sourcePath

        return CircuitJsonKicadProjectPcbModelBuilder.#modelNode({
            path: modelPath,
            ...CircuitJsonKicadProjectPcbModelBuilder.#placement(
                context,
                // Models lie in the footprint the same way in a library.
                row.placedPcbComponent || row.pcbComponent || {},
                cadComponent
            ),
            scale: CircuitJsonKicadProjectPcbModelBuilder.#modelScale(
                cadComponent,
                sourcePath
            )
        })
    }

    /**
     * Builds one KiCad model node.
     * @param {{ path: string, offset?: object, rotate?: object, scale?: object }} model Model row.
     * @returns {Array}
     */
    static #modelNode(model) {
        return [
            'model',
            model.path,
            [
                'offset',
                [
                    'xyz',
                    Utils.round(model.offset?.x || 0),
                    Utils.round(model.offset?.y || 0),
                    Utils.round(model.offset?.z || 0)
                ]
            ],
            [
                'scale',
                [
                    'xyz',
                    Utils.round(model.scale?.x || 1),
                    Utils.round(model.scale?.y || 1),
                    Utils.round(model.scale?.z || 1)
                ]
            ],
            [
                'rotate',
                [
                    'xyz',
                    Utils.round(model.rotate?.x || 0),
                    Utils.round(model.rotate?.y || 0),
                    Utils.round(model.rotate?.z || 0)
                ]
            ]
        ]
    }

    /**
     * Builds a model path for footprint references.
     * @param {string} prefix Model path prefix.
     * @param {string} name Model file name.
     * @returns {string}
     */
    static modelPath(prefix, name) {
        const normalizedPrefix = String(prefix || '')
        return (
            normalizedPrefix +
            (normalizedPrefix.endsWith('/') ? '' : '/') +
            name
        )
    }

    /**
     * Resolves a footprint model reference path for a normalized model file.
     * @param {object} context Export context.
     * @param {object} modelFile Normalized model file.
     * @returns {string}
     */
    static #resolvedModelPath(context, modelFile) {
        const explicit = Utils.text(modelFile.modelPath || modelFile.model_path)
        if (explicit) return explicit
        const outputPath = Utils.normalizeBasePath(modelFile.outputPath)
        const outputDirectory =
            CircuitJsonKicadProjectPcbModelBuilder.#outputDirectory(outputPath)
        if (
            outputPath &&
            outputDirectory &&
            outputDirectory !== Utils.normalizeBasePath(context.modelDirectory)
        ) {
            return '${KIPRJMOD}/' + outputPath
        }
        return CircuitJsonKicadProjectPcbModelBuilder.modelPath(
            context.modelPathPrefix,
            modelFile.name
        )
    }

    /**
     * Resolves the directory portion of an output path.
     * @param {string} outputPath Archive-relative model output path.
     * @returns {string}
     */
    static #outputDirectory(outputPath) {
        if (!outputPath.includes('/')) return ''
        return outputPath.split('/').slice(0, -1).join('/')
    }

    /**
     * Resolves CAD component rows for one footprint.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {object[]}
     */
    static #cadComponents(context, row) {
        const componentId = Utils.text(row?.pcbComponent?.pcb_component_id)
        if (!componentId) return []
        return context.cadComponents?.byPcbComponentId?.get(componentId) || []
    }

    /**
     * Returns true when any CAD component rows are present.
     * @param {object} context Export context.
     * @returns {boolean}
     */
    static #hasCadComponents(context) {
        return (
            context.cadComponents?.byPcbComponentId instanceof Map &&
            context.cadComponents.byPcbComponentId.size > 0
        )
    }

    /**
     * Resolves the preferred model source path for a CAD component.
     * @param {object} cadComponent CAD component row.
     * @returns {string}
     */
    static #modelSourcePath(cadComponent) {
        return Utils.text(
            cadComponent?.model_step_url ||
                cadComponent?.model_wrl_url ||
                cadComponent?.model_obj_url ||
                cadComponent?.model_glb_url ||
                cadComponent?.model_gltf_url ||
                cadComponent?.model_url ||
                cadComponent?.model_path ||
                cadComponent?.path ||
                ''
        )
    }

    /**
     * Resolves the model file matching a source path.
     * @param {object[]} modelFiles Normalized model files.
     * @param {string} sourcePath Source path.
     * @returns {object | null}
     */
    static #modelFileForSource(modelFiles, sourcePath) {
        const sourceKey =
            CircuitJsonKicadProjectPcbModelBuilder.#sourceKey(sourcePath)
        const sourceName = Utils.baseName(sourcePath).toLowerCase()
        return (
            (modelFiles || []).find((model) => {
                const modelKey =
                    CircuitJsonKicadProjectPcbModelBuilder.#sourceKey(
                        model.sourcePath
                    )
                const modelName = Utils.baseName(model.name).toLowerCase()
                return (
                    modelKey === sourceKey ||
                    (!!sourceName && modelName === sourceName)
                )
            }) || null
        )
    }

    /**
     * Resolves a normalized source path key.
     * @param {unknown} sourcePath Candidate source path.
     * @returns {string}
     */
    static #sourceKey(sourcePath) {
        return Utils.text(sourcePath).split('?')[0].split('#')[0].toLowerCase()
    }

    /**
     * Resolves how a model lies in its footprint. Rows of KiCad files state
     * this themselves, in the way KiCad counts.
     * @param {object} context Export context.
     * @param {object} component PCB component row.
     * @param {object} cadComponent CAD component row.
     * @returns {{ offset: { x: number, y: number, z: number }, rotate: { x: number, y: number, z: number } }}
     */
    static #placement(context, component, cadComponent) {
        const Builder = CircuitJsonKicadProjectPcbModelBuilder
        const center = Utils.point(component) || { x: 0, y: 0 }
        const surface = Builder.#boardSurfaceZ(context, component)
        const nothing = { x: 0, y: 0, z: 0 }
        const footprint = {
            ...center,
            z: surface,
            rotation: Utils.number(component.rotation, 0),
            isBottom: Utils.side(component.layer || component.side) === 'bottom'
        }
        const statedOffset = Builder.#point3(cadComponent.model_offset)
        const isStated = Boolean(statedOffset || cadComponent.model_rotation)
        const placement = Placement.local(footprint, {
            position: Builder.#point3(cadComponent.position) || {
                ...center,
                z: 0
            },
            origin:
                Builder.#point3(
                    cadComponent.model_origin_position ||
                        cadComponent.modelOriginPosition
                ) || nothing,
            rotation: isStated
                ? nothing
                : Builder.#boardRotation(footprint, cadComponent.rotation)
        })
        if (!isStated) return placement
        const offset = statedOffset || nothing
        return {
            offset: {
                x: placement.offset.x + offset.x,
                y: placement.offset.y + offset.y,
                z: placement.offset.z + offset.z
            },
            rotate: Builder.#rotationObject(cadComponent.model_rotation)
        }
    }

    /**
     * Resolves the turn of a model on the board. Without a stated one the
     * model follows its footprint.
     * @param {{ rotation: number, isBottom: boolean }} footprint Footprint.
     * @param {unknown} rotation Stated turn.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #boardRotation(footprint, rotation) {
        return rotation === undefined || rotation === null
            ? {
                  x: footprint.isBottom ? 180 : 0,
                  y: 0,
                  z: footprint.isBottom
                      ? -footprint.rotation
                      : footprint.rotation
              }
            : CircuitJsonKicadProjectPcbModelBuilder.#rotationObject(rotation)
    }

    /**
     * Resolves the board surface Z for a component side.
     * @param {object} context Export context.
     * @param {object} component PCB component row.
     * @returns {number}
     */
    static #boardSurfaceZ(context, component) {
        const thickness = Utils.number(
            context.board?.thickness ??
                context.board?.pcb_thickness ??
                context.board?.board_thickness,
            0
        )
        if (!thickness) return 0
        return Utils.side(component.layer || component.side) === 'bottom'
            ? -thickness / 2
            : thickness / 2
    }

    /**
     * Resolves model scale. A scale for each axis is one that KiCad uses. The
     * unit of a model is stated in millimeters, and KiCad already counts some
     * formats in a unit of its own.
     * @param {object} cadComponent CAD component row.
     * @param {string} sourcePath Path or URL of the model file.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #modelScale(cadComponent, sourcePath) {
        const objectScale = CircuitJsonKicadProjectPcbModelBuilder.#scaleObject(
            cadComponent?.scale || cadComponent?.model_scale
        )
        if (objectScale) return objectScale

        const scale =
            Utils.number(
                cadComponent?.model_unit_to_mm_scale_factor ??
                    cadComponent?.model_scale ??
                    cadComponent?.scale,
                1
            ) / KicadModelUnit.millimeters(sourcePath)
        return { x: scale, y: scale, z: scale }
    }

    /**
     * Resolves one scale object.
     * @param {unknown} value Candidate scale.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static #scaleObject(value) {
        if (!value || typeof value !== 'object') return null
        return {
            x: Utils.number(value.x, 1),
            y: Utils.number(value.y, 1),
            z: Utils.number(value.z, 1)
        }
    }

    /**
     * Resolves one 3D point object.
     * @param {unknown} value Candidate point.
     * @returns {{ x: number, y: number, z: number } | null}
     */
    static #point3(value) {
        if (!value || typeof value !== 'object') return null
        const x = Utils.number(value.x, NaN)
        const y = Utils.number(value.y, NaN)
        const z = Utils.number(value.z, 0)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null
        return { x, y, z }
    }

    /**
     * Resolves one rotation object.
     * @param {unknown} value Candidate rotation.
     * @returns {{ x: number, y: number, z: number }}
     */
    static #rotationObject(value) {
        if (value && typeof value === 'object') {
            return {
                x: Utils.number(value.x, 0),
                y: Utils.number(value.y, 0),
                z: Utils.number(value.z, 0)
            }
        }

        return { x: 0, y: 0, z: Utils.number(value, 0) }
    }
}
