// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonDistinctIds } from './CircuitJsonDistinctIds.mjs'
import { CircuitJsonModelAdapterElements as Elements } from './CircuitJsonModelAdapterElements.mjs'
import { CircuitJsonModelAdapterPrimitives as Primitives } from './CircuitJsonModelAdapterPrimitives.mjs'
import { NumberExtent } from '../kicad/NumberExtent.mjs'

/**
 * Projects parsed pads of boards and library footprints into CircuitJSON.
 */
export class CircuitJsonPcbPadBuilder {
    /**
     * Adds to the owner of each pad the id of its source port. Pads of a part
     * that share a name share the port. Names that differ only in case or
     * punctuation, such as `1` and `-1`, are different pins.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>[]} pads Renderer-model pads.
     * @param {{ sourceComponentId: string, pcbComponentId: string }[]} owners Parts that own the pads.
     * @returns {{ sourceComponentId: string, pcbComponentId: string, sourcePortId: string | undefined }[]}
     */
    static withSourcePorts(idScope, pads, owners) {
        const keys = pads.map((pad, index) => {
            const label = CircuitJsonPcbPadBuilder.#label(pad)
            return label && owners[index].sourceComponentId + '\n' + label
        })
        const places = new Map(keys.map((key, index) => [key, index]))
        const ids = CircuitJsonDistinctIds.byName(
            keys.filter(Boolean),
            (key) => {
                const index = places.get(key)
                return Primitives.sourcePortId(
                    idScope,
                    pads[index],
                    index,
                    owners[index].sourceComponentId
                )
            }
        )
        return owners.map((owner, index) => ({
            ...owner,
            sourcePortId: ids.get(keys[index])
        }))
    }

    /**
     * Returns the number of a pad as its file states it.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @returns {string} The number, or an empty text.
     */
    static #label(pad) {
        return Primitives.string(
            pad.name || pad.pinName || pad.pinNumber || pad.number,
            ''
        )
    }

    /**
     * Appends one pad with its port. A pad without a number has no port,
     * because no pin of a symbol can belong to it. A pad without copper is an
     * opening and no pad.
     * @param {object[]} circuitJson CircuitJSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {number} padIndex Pad index.
     * @param {{ sourceComponentId: string, pcbComponentId: string, sourcePortId: string | undefined }} owner Part that owns the pad, with its source port.
     * @param {Map<string, string>} sourceNetIds Source net lookup.
     * @returns {{ pcbPortId: string, sourcePortId: string, sourceNetId: string | undefined, center: { x: number, y: number }, layers: string[] } | null} Port placement.
     */
    static append(circuitJson, idScope, pad, padIndex, owner, sourceNetIds) {
        if (CircuitJsonPcbPadBuilder.#isOpening(pad)) {
            CircuitJsonPcbPadBuilder.#appendPasteOpening(
                circuitJson,
                idScope,
                pad,
                padIndex,
                owner
            )
            return null
        }

        const sourceNetId = Elements.sourceNetIdForPrimitive(
            circuitJson,
            idScope,
            pad,
            sourceNetIds
        )
        const port = CircuitJsonPcbPadBuilder.#appendPort(
            circuitJson,
            idScope,
            pad,
            owner
        )
        const row = Primitives.isThroughHolePad(pad)
            ? Elements.pcbHole(idScope, pad, padIndex, {
                  center: Primitives.milPoint(pad.x, pad.y),
                  layers: Primitives.layers(pad),
                  pcbComponentId: owner.pcbComponentId,
                  pcbPortId: port?.pcbPortId,
                  portHints: port?.portHints || []
              })
            : CircuitJsonPcbPadBuilder.#smtPad(
                  idScope,
                  pad,
                  padIndex,
                  owner,
                  port
              )
        if (sourceNetId) row.source_net_id = sourceNetId
        const sourceLayers = CircuitJsonPcbPadBuilder.#unusualLayers(pad, row)
        if (sourceLayers) row.source_layers = sourceLayers
        circuitJson.push(row)

        return port
            ? {
                  pcbPortId: port.pcbPortId,
                  sourcePortId: port.sourcePortId,
                  sourceNetId,
                  center: port.center,
                  layers: port.layers
              }
            : null
    }

    /**
     * Appends the source port and the board port of a numbered pad.
     * @param {object[]} circuitJson CircuitJSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {{ sourceComponentId: string, pcbComponentId: string, sourcePortId: string | undefined }} owner Part that owns the pad, with its source port.
     * @returns {{ pcbPortId: string, sourcePortId: string, portHints: string[], center: { x: number, y: number }, layers: string[] } | null}
     */
    static #appendPort(circuitJson, idScope, pad, owner) {
        const number = CircuitJsonPcbPadBuilder.#label(pad)
        if (!number) return null

        const name = Primitives.sourcePortName(number)
        const portHints = Primitives.sourcePortHints(name, number)
        const { sourcePortId } = owner
        const pcbPortId = Primitives.id(idScope, ['pcb_port', sourcePortId])
        const pinNumber = Primitives.pinNumber(number)
        const center = Primitives.isThroughHolePad(pad)
            ? Primitives.milPoint(pad.x, pad.y)
            : Primitives.smtPadCenter(pad)
        const layers = Primitives.layers(pad)

        circuitJson.push({
            type: 'source_port',
            source_port_id: sourcePortId,
            source_component_id: owner.sourceComponentId,
            name,
            port_hints: portHints,
            ...(pinNumber === undefined ? {} : { pin_number: pinNumber })
        })
        circuitJson.push({
            type: 'pcb_port',
            pcb_port_id: pcbPortId,
            source_port_id: sourcePortId,
            pcb_component_id: owner.pcbComponentId,
            x: center.x,
            y: center.y,
            layers
        })
        return { pcbPortId, sourcePortId, portHints, center, layers }
    }

    /**
     * Builds the row of one surface pad.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {number} padIndex Pad index.
     * @param {{ sourceComponentId: string, pcbComponentId: string }} owner Part that owns the pad.
     * @param {{ pcbPortId: string, sourcePortId: string, portHints: string[] } | null} port Port of the pad.
     * @returns {object}
     */
    static #smtPad(idScope, pad, padIndex, owner, port) {
        const center = Primitives.smtPadCenter(pad)
        const coveredWithSolderMask =
            Primitives.smtPadCoveredWithSolderMask(pad)
        const solderMaskMargin = Primitives.smtPadSolderMaskMargin(pad)
        const row = {
            type: 'pcb_smtpad',
            pcb_smtpad_id: Primitives.id(idScope, [
                'pcb_smtpad',
                port?.sourcePortId ||
                    owner.pcbComponentId + '_unnumbered_' + padIndex
            ]),
            pcb_component_id: owner.pcbComponentId,
            ...(port ? { pcb_port_id: port.pcbPortId } : {}),
            x: center.x,
            y: center.y,
            layer: Primitives.layerName(pad),
            port_hints: port?.portHints || []
        }
        if (coveredWithSolderMask !== undefined) {
            row.is_covered_with_solder_mask = coveredWithSolderMask
        }
        if (solderMaskMargin !== undefined) {
            row.soldermask_margin = solderMaskMargin
        }

        const geometry = Primitives.smtPadGeometry(pad)
        row.shape = geometry.shape
        if (geometry.shape === 'polygon') {
            row.points = geometry.points
            return row
        }
        if (geometry.shape === 'circle') {
            row.radius = Primitives.round(
                Math.max(geometry.width, geometry.height) / 2
            )
            return row
        }
        row.width = geometry.width
        row.height = geometry.height
        if (geometry.cornerRadius) row.corner_radius = geometry.cornerRadius
        if (geometry.shape === 'pill') row.radius = geometry.radius
        if (geometry.rotation) {
            row.shape =
                geometry.shape === 'pill' ? 'rotated_pill' : 'rotated_rect'
            row.ccw_rotation = geometry.rotation
        }
        return row
    }

    /**
     * Returns the box around an outline.
     * @param {{ x: number, y: number }[]} points Outline points.
     * @returns {{ x: number, y: number, width: number, height: number }} Center and size.
     */
    static #box(points) {
        const xs = points.map((point) => point.x)
        const ys = points.map((point) => point.y)
        const [left, right] = [NumberExtent.min(xs), NumberExtent.max(xs)]
        const [low, high] = [NumberExtent.min(ys), NumberExtent.max(ys)]
        return {
            x: Primitives.round((left + right) / 2),
            y: Primitives.round((low + high) / 2),
            width: Primitives.round(right - left),
            height: Primitives.round(high - low)
        }
    }

    /**
     * Appends the paste of a pad without copper. CircuitJSON has rows for
     * paste, but none for a sole opening of the solder mask and none for paste
     * with a free outline.
     * @param {object[]} circuitJson CircuitJSON element sink.
     * @param {string} idScope Deterministic id scope.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {number} padIndex Pad index.
     * @param {{ pcbComponentId: string }} owner Part that owns the pad.
     * @returns {void}
     */
    static #appendPasteOpening(circuitJson, idScope, pad, padIndex, owner) {
        const layers = Primitives.array(pad.layers).map(String)
        const paste = layers.find((layer) => /\.Paste$/u.test(layer))
        const opening = CircuitJsonPcbPadBuilder.#opening(pad)
        const geometry = Primitives.smtPadGeometry(opening)
        if (!paste) return

        const center = geometry.points.length
            ? CircuitJsonPcbPadBuilder.#box(geometry.points)
            : Primitives.smtPadCenter(opening)
        const row = {
            type: 'pcb_solder_paste',
            pcb_solder_paste_id: Primitives.id(idScope, [
                'pcb_solder_paste',
                padIndex
            ]),
            pcb_component_id: owner.pcbComponentId,
            layer: paste.startsWith('B.') ? 'bottom' : 'top',
            x: center.x,
            y: center.y
        }
        if (layers.length > 1) row.source_layers = layers

        if (geometry.points.length) {
            // Paste rows know no free outline, so the box stands for it, and
            // the points tell the real one.
            row.shape = 'rect'
            row.width = center.width
            row.height = center.height
            row.points = geometry.points
        } else if (geometry.shape === 'circle') {
            row.shape = 'circle'
            row.radius = Primitives.round(
                Math.max(geometry.width, geometry.height) / 2
            )
        } else {
            row.shape = geometry.shape
            row.width = geometry.width
            row.height = geometry.height
            const isPill = geometry.shape === 'pill'
            const cornerRadius = isPill
                ? geometry.radius
                : geometry.cornerRadius
            if (geometry.rotation) {
                row.shape = 'rotated_rect'
                row.ccw_rotation = geometry.rotation
            }
            if (isPill && !geometry.rotation) row.radius = geometry.radius
            else if (cornerRadius) row.corner_radius = cornerRadius
        }
        circuitJson.push(row)
    }

    /**
     * Gives an opening the size and the corners of its pad. A renderer model
     * states both for copper only.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @returns {Record<string, unknown>}
     */
    static #opening(pad) {
        const source = pad.kicadPad
        if (!source) return pad
        return {
            ...pad,
            sizeTopX: Primitives.milLength(source.width),
            sizeTopY: Primitives.milLength(source.height),
            cornerRadiusTop: undefined,
            cornerRadiusBottom: undefined
        }
    }

    /**
     * Returns whether a pad only opens the solder mask or the paste mask.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @returns {boolean}
     */
    static #isOpening(pad) {
        const layers = CircuitJsonPcbPadBuilder.#kicadLayers(pad)
        return (
            layers.length > 0 &&
            !Primitives.isThroughHolePad(pad) &&
            !layers.some((layer) => layer.endsWith('.Cu'))
        )
    }

    /**
     * Returns the layers of a pad when its row cannot tell them otherwise.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @param {object} row CircuitJSON row of the pad.
     * @returns {string[] | null}
     */
    static #unusualLayers(pad, row) {
        const layers = CircuitJsonPcbPadBuilder.#kicadLayers(pad)
        if (!layers.length) return null
        const side = row.layer === 'bottom' ? 'B' : 'F'
        const usual =
            row.type === 'pcb_smtpad'
                ? [
                      side + '.Cu',
                      side + '.Paste',
                      ...(row.is_covered_with_solder_mask === true
                          ? []
                          : [side + '.Mask'])
                  ]
                : ['*.Cu', '*.Mask']
        return layers.length === usual.length &&
            usual.every((layer) => layers.includes(layer))
            ? null
            : layers
    }

    /**
     * Reads the KiCad layers of a pad. Pads of other sources name one layer
     * in their own way.
     * @param {Record<string, unknown>} pad Renderer-model pad.
     * @returns {string[]}
     */
    static #kicadLayers(pad) {
        const layers = Primitives.array(pad.layers).map(String)
        return layers.every((layer) => /^(?:[FB*]|F&B|In\d+)\./u.test(layer))
            ? layers
            : layers.filter((layer) => layer.includes('.'))
    }
}
