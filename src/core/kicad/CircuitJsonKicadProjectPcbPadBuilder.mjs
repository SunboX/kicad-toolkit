// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectPcbNetResolver as NetResolver } from './CircuitJsonKicadProjectPcbNetResolver.mjs'
import { CircuitJsonKicadProjectPcbPadGeometry as Geometry } from './CircuitJsonKicadProjectPcbPadGeometry.mjs'
import { CircuitJsonKicadProjectPcbRows as PcbRows } from './CircuitJsonKicadProjectPcbRows.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const OPENING_TYPE = 'pcb_solder_paste'
const PAD_TYPES = new Set(['pcb_smtpad', 'pcb_plated_hole', 'pcb_hole'])
const PCB_MIL_TO_MM = 0.0254

/**
 * Builds KiCad footprint pad nodes from CircuitJSON PCB pad and hole rows.
 */
export class CircuitJsonKicadProjectPcbPadBuilder {
    /**
     * Builds pad nodes for one component footprint.
     * @param {object} context Export context.
     * @param {object} row Component row.
     * @returns {Array[]}
     */
    static componentPadNodes(context, row) {
        const component = row.pcbComponent || {}
        const rows = PcbRows.owned(context, row).map(({ element }) => element)
        const pads = rows.filter((element) => PAD_TYPES.has(element.type))
        const openings = rows.filter((element) =>
            CircuitJsonKicadProjectPcbPadBuilder.#isOwnOpening(element, pads)
        )
        return [...pads, ...openings].map((pad, index) =>
            CircuitJsonKicadProjectPcbPadBuilder.padNode(
                context,
                component,
                pad,
                index
            )
        )
    }

    /**
     * Builds one KiCad pad node.
     * @param {object} context Export context.
     * @param {object} component PCB component.
     * @param {object} pad CircuitJSON pad, hole, or paste opening.
     * @param {number} index Pad index.
     * @returns {Array}
     */
    static padNode(context, component, pad, index) {
        const center = CircuitJsonKicadProjectPcbPadBuilder.padCenter(pad) || {
            x: index,
            y: 0
        }
        const type = Geometry.type(pad)
        const shape = Geometry.shape(pad)
        const size = Geometry.size(pad)
        const netName = NetResolver.netName(context, pad)
        const netId = netName ? context.netMap.get(netName) || 0 : 0
        const local = PcbRows.localPoint(
            component,
            Geometry.anchor(pad, center)
        )

        return [
            'pad',
            CircuitJsonKicadProjectPcbPadBuilder.padNumber(context, pad, index),
            type,
            shape,
            ['at', local.x, local.y, Geometry.angle(pad)],
            ['size', size.width, size.height],
            ...CircuitJsonKicadProjectPcbPadBuilder.#drillNodes(pad),
            [
                'layers',
                ...CircuitJsonKicadProjectPcbPadBuilder.#layers(pad, type)
            ],
            ...(shape === 'roundrect'
                ? [['roundrect_rratio', Geometry.roundrectRatio(pad)]]
                : []),
            ...(shape === 'custom'
                ? CircuitJsonKicadProjectPcbPadBuilder.#customNodes(pad, center)
                : []),
            ...(netName ? [['net', netId, netName]] : []),
            ...CircuitJsonKicadProjectPcbPadBuilder.policyNodes(pad)
        ]
    }

    /**
     * Resolves one pad number. A pad with an empty list of names, or with a pin
     * that states neither a number nor names, has no number. A pad that says
     * nothing about its pin gets a running number.
     * @param {object} context Export context.
     * @param {object} pad Pad element.
     * @param {number} index Pad index.
     * @returns {string}
     */
    static padNumber(context, pad, index) {
        if (pad?.type === 'pcb_hole' || pad?.type === OPENING_TYPE) return ''
        const pcbPort = context.pcbPorts.get(Utils.text(pad.pcb_port_id))
        const sourcePort = context.sourcePorts.byId.get(
            Utils.text(pcbPort?.source_port_id)
        )
        const stated = pad.port_hints ?? sourcePort?.port_hints
        const hints = Array.isArray(stated) ? stated : []
        const pinHint = hints.find((hint) => /^pin[A-Za-z0-9_]+$/iu.test(hint))
        const gridHint = hints.find((hint) =>
            /^[A-Za-z]*\d[A-Za-z0-9_]*$/u.test(hint)
        )
        return Utils.text(
            sourcePort?.pin_number ??
                pad.number ??
                (Utils.text(pad.name) ||
                    (pinHint ? pinHint.replace(/^pin/iu, '') : '') ||
                    gridHint ||
                    hints.find((hint) => Utils.text(hint)) ||
                    (sourcePort || Array.isArray(stated) ? '' : index + 1))
        )
    }

    /**
     * Resolves a pad center from point or polygon data.
     * @param {object} pad Pad or hole element.
     * @returns {{ x: number, y: number } | null}
     */
    static padCenter(pad) {
        const point = Utils.point(pad)
        if (point) return point
        const points = Utils.points(pad)
        if (!points.length) return null
        return {
            x: Utils.round(
                points.reduce((sum, entry) => sum + entry.x, 0) / points.length
            ),
            y: Utils.round(
                points.reduce((sum, entry) => sum + entry.y, 0) / points.length
            )
        }
    }

    /**
     * Returns whether a row is an opening of its own in the paste mask. Paste
     * at the place of a pad that has paste itself comes with the pad.
     * @param {object} element PCB row.
     * @param {object[]} pads Pads of the same part.
     * @returns {boolean}
     */
    static #isOwnOpening(element, pads) {
        if (element.type !== OPENING_TYPE) return false
        if (Utils.text(element.pcb_smtpad_id)) return false
        const center = Utils.point(element)
        const paste =
            Utils.side(element.layer) === 'bottom' ? 'B.Paste' : 'F.Paste'
        return !pads.some((pad) => {
            const point = CircuitJsonKicadProjectPcbPadBuilder.padCenter(pad)
            return (
                point &&
                center &&
                point.x === center.x &&
                point.y === center.y &&
                CircuitJsonKicadProjectPcbPadBuilder.#layers(
                    pad,
                    Geometry.type(pad)
                ).some((layer) => layer === paste || layer === '*.Paste')
            )
        })
    }

    /**
     * Resolves the first layer of a pad.
     * @param {object} pad Pad element.
     * @returns {unknown}
     */
    static #layer(pad) {
        return Array.isArray(pad.layers) && pad.layers.length
            ? pad.layers[0]
            : pad.layer || pad.side
    }

    /**
     * Resolves KiCad pad layers. A row states them only when they differ from
     * the usual ones.
     * @param {object} pad Pad element.
     * @param {string} type KiCad pad type.
     * @returns {string[]}
     */
    static #layers(pad, type) {
        if (Array.isArray(pad.source_layers) && pad.source_layers.length) {
            return pad.source_layers.map((layer) => Utils.text(layer))
        }
        if (type !== 'smd') return ['*.Cu', '*.Mask']
        const side =
            Utils.side(CircuitJsonKicadProjectPcbPadBuilder.#layer(pad)) ===
            'bottom'
                ? 'B'
                : 'F'
        if (pad.type === OPENING_TYPE) return [side + '.Paste']
        return pad.is_covered_with_solder_mask === true
            ? [side + '.Cu', side + '.Paste']
            : [side + '.Cu', side + '.Paste', side + '.Mask']
    }

    /**
     * Builds drill nodes for plated and non-plated holes.
     * @param {object} pad Pad or hole element.
     * @returns {Array[]}
     */
    static #drillNodes(pad) {
        if (!Geometry.hasDrill(pad)) return []
        const drill = Geometry.drill(pad)
        const offset = Geometry.copperOffset(pad)
        const offsetNode = offset ? [['offset', offset.x, offset.y]] : []
        return drill.isOval
            ? [['drill', 'oval', drill.width, drill.height, ...offsetNode]]
            : [['drill', drill.diameter, ...offsetNode]]
    }

    /**
     * Builds custom pad option and primitive nodes.
     * @param {object} pad Pad element.
     * @param {{ x: number, y: number }} center Place of the copper.
     * @returns {Array[]}
     */
    static #customNodes(pad, center) {
        const outline = Geometry.localOutline(pad, center)
        return [
            ['options', ['anchor', 'circle']],
            [
                'primitives',
                [
                    'gr_poly',
                    [
                        'pts',
                        ...outline.map((point) => ['xy', point.x, point.y])
                    ],
                    ['width', 0],
                    ['fill', 'yes']
                ]
            ]
        ]
    }

    /**
     * Builds local pad policy override nodes.
     * @param {object} pad Pad element.
     * @returns {Array[]}
     */
    static policyNodes(pad) {
        return [
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'solder_mask_margin',
                pad,
                [
                    'solderMaskMargin',
                    'solder_mask_margin',
                    'soldermask_margin',
                    {
                        name: 'solderMaskExpansion',
                        multiplier: PCB_MIL_TO_MM
                    }
                ]
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'solder_paste_margin',
                pad,
                [
                    'solderPasteMargin',
                    'solder_paste_margin',
                    {
                        name: 'pasteMaskExpansion',
                        multiplier: PCB_MIL_TO_MM
                    }
                ]
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'solder_paste_margin_ratio',
                pad,
                ['solderPasteMarginRatio', 'solder_paste_margin_ratio']
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'clearance',
                pad,
                [
                    'clearance',
                    {
                        name: 'powerPlaneClearance',
                        multiplier: PCB_MIL_TO_MM
                    }
                ]
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'zone_connect',
                pad,
                ['zoneConnect', 'zone_connect', 'planeConnectionStyle']
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'thermal_bridge_width',
                pad,
                [
                    'thermalBridgeWidth',
                    'thermal_bridge_width',
                    {
                        name: 'thermalReliefConductorWidth',
                        multiplier: PCB_MIL_TO_MM
                    }
                ]
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'thermal_bridge_angle',
                pad,
                ['thermalBridgeAngle', 'thermal_bridge_angle']
            ),
            CircuitJsonKicadProjectPcbPadBuilder.policyNumberNode(
                'thermal_gap',
                pad,
                [
                    'thermalGap',
                    'thermal_gap',
                    {
                        name: 'thermalReliefAirGap',
                        multiplier: PCB_MIL_TO_MM
                    }
                ]
            )
        ].filter(Boolean)
    }

    /**
     * Builds one local pad policy node from the first finite source field.
     * @param {string} nodeName KiCad node name.
     * @param {object} pad Pad element.
     * @param {(string | { name: string, multiplier?: number })[]} fields Candidate source fields.
     * @returns {Array | null}
     */
    static policyNumberNode(nodeName, pad, fields) {
        for (const field of fields) {
            const fieldName =
                typeof field === 'string' ? field : Utils.text(field.name)
            const multiplier =
                typeof field === 'string'
                    ? 1
                    : Utils.number(field.multiplier, 1)
            const value = Utils.number(pad?.[fieldName], NaN)
            if (Number.isFinite(value)) {
                return [nodeName, Utils.round(value * multiplier)]
            }
        }
        return null
    }

    /**
     * Resolves a standalone footprint name from explicit identity or geometry.
     * @param {object} element Pad or hole element.
     * @param {number} index Element index.
     * @returns {string}
     */
    static standaloneFootprintName(element, index) {
        const explicit = Utils.text(
            element.pcb_smtpad_id ||
                element.pcb_plated_hole_id ||
                element.pcb_hole_id ||
                element.name
        )
        if (explicit) return Utils.safeName(explicit)
        return Utils.safeName(
            CircuitJsonKicadProjectPcbPadBuilder.#geometryFootprintName(
                element,
                index
            )
        )
    }

    /**
     * Builds a unique standalone footprint name.
     * @param {string} name Candidate footprint name.
     * @param {Set<string>} usedNames Used names.
     * @returns {string}
     */
    static uniqueStandaloneFootprintName(name, usedNames) {
        const baseName = Utils.safeName(name)
        let candidate = baseName
        let index = 2
        while (usedNames.has(candidate.toLowerCase())) {
            candidate = baseName + '_' + index
            index += 1
        }
        usedNames.add(candidate.toLowerCase())
        return candidate
    }

    /**
     * Builds a geometry-derived footprint name for an anonymous pad or hole.
     * @param {object} element Pad or hole element.
     * @param {number} index Fallback index.
     * @returns {string}
     */
    static #geometryFootprintName(element, index) {
        const padType = Geometry.type(element)
        const shape =
            CircuitJsonKicadProjectPcbPadBuilder.#shapeNameForGeometry(element)
        const rotation = Geometry.angle(element)
        const rotationToken = rotation
            ? '_R' + CircuitJsonKicadProjectPcbPadBuilder.#numberToken(rotation)
            : ''

        if (padType === 'np_thru_hole') {
            return (
                'NPTH_' +
                shape +
                '_Drill_' +
                CircuitJsonKicadProjectPcbPadBuilder.#drillToken(element) +
                rotationToken
            )
        }
        if (padType === 'thru_hole') {
            return (
                'PTH_' +
                shape +
                '_' +
                CircuitJsonKicadProjectPcbPadBuilder.#dimensionToken(
                    Geometry.size(element).width,
                    Geometry.size(element).height
                ) +
                '_Drill_' +
                CircuitJsonKicadProjectPcbPadBuilder.#drillToken(element) +
                rotationToken
            )
        }
        if (padType === 'smd') {
            return (
                'SMD_' +
                shape +
                '_' +
                CircuitJsonKicadProjectPcbPadBuilder.#dimensionToken(
                    Geometry.size(element).width,
                    Geometry.size(element).height
                ) +
                rotationToken
            )
        }
        return 'Board_Pad_' + (index + 1)
    }

    /**
     * Resolves a human-readable pad shape token for generated names.
     * @param {object} element Pad or hole element.
     * @returns {string}
     */
    static #shapeNameForGeometry(element) {
        const shape = Geometry.shape(element)
        return shape
            .split('_')
            .map(
                (part) =>
                    part.slice(0, 1).toUpperCase() + part.slice(1).toLowerCase()
            )
            .join('_')
    }

    /**
     * Builds a drill-size token for generated names.
     * @param {object} element Pad or hole element.
     * @returns {string}
     */
    static #drillToken(element) {
        const drill = Geometry.drill(element)
        return drill.isOval
            ? CircuitJsonKicadProjectPcbPadBuilder.#dimensionToken(
                  drill.width,
                  drill.height
              )
            : CircuitJsonKicadProjectPcbPadBuilder.#numberToken(drill.diameter)
    }

    /**
     * Builds a size token for generated names.
     * @param {number} width Width value.
     * @param {number} height Height value.
     * @returns {string}
     */
    static #dimensionToken(width, height) {
        const widthToken =
            CircuitJsonKicadProjectPcbPadBuilder.#numberToken(width)
        const heightToken =
            CircuitJsonKicadProjectPcbPadBuilder.#numberToken(height)
        return widthToken === heightToken
            ? widthToken
            : widthToken + 'x' + heightToken
    }

    /**
     * Builds a KiCad-name-safe number token.
     * @param {number} value Numeric value.
     * @returns {string}
     */
    static #numberToken(value) {
        return String(Utils.round(value))
            .replace(/-/gu, 'm')
            .replace(/\./gu, '_')
    }
}
