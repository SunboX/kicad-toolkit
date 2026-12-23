// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectMetadata as Metadata } from './CircuitJsonKicadProjectMetadata.mjs'
import { CircuitJsonKicadProjectSchematicExtent as Extent } from './CircuitJsonKicadProjectSchematicExtent.mjs'
import { CircuitJsonKicadProjectSchematicPins as Pins } from './CircuitJsonKicadProjectSchematicPins.mjs'
import { CircuitJsonKicadProjectSchematicShapes as Shapes } from './CircuitJsonKicadProjectSchematicShapes.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

// Distance in millimeters of parts that no row places.
const DEFAULT_DISTANCE = 20
const LETTERS_IN_ALPHABET = 26

/**
 * Collects the parts of a schematic with everything that KiCad needs to draw
 * them. A part has one or more units. Each unit is a schematic component with
 * pins and shapes around an origin.
 */
export class CircuitJsonKicadProjectSchematicParts {
    /**
     * Lists the parts of a document.
     * @param {object} context Export context.
     * @param {object[]} [componentRows] Component rows to read.
     * @returns {{ row: object, reference: string, value: string, isStandIn: boolean, hasLetters: boolean, units: object[] }[]}
     */
    static list(context, componentRows = context.componentRows) {
        const document = {
            context,
            rows: CircuitJsonKicadProjectSchematicParts.#index(context),
            standAtSymbol: Pins.standAtSymbol(context.elements)
        }
        const distance =
            DEFAULT_DISTANCE / SchematicTransform.scaleFromContext(context)
        return componentRows.flatMap((row, index) => {
            const components = document.rows.components.get(row.sourceId) || [
                null
            ]
            const units = components.map((component) =>
                CircuitJsonKicadProjectSchematicParts.#unit(
                    document,
                    row,
                    component,
                    { x: index * distance, y: 0 }
                )
            )
            return CircuitJsonKicadProjectSchematicParts.#groups(
                row,
                units
            ).map((group) =>
                CircuitJsonKicadProjectSchematicParts.#part(
                    document,
                    // Parts that share a row have the fields of their own
                    // component.
                    {
                        ...row,
                        schematicComponent:
                            group[0].component || row.schematicComponent
                    },
                    group
                )
            )
        })
    }

    /**
     * Finds the drawing rows of every component and every symbol.
     * @param {object} context Export context.
     * @returns {{ order: Map<object, number>, components: Map<string, object[]>, byComponent: Map<string, object[]>, bySymbol: Map<string, object[]>, symbols: Map<string, object> }}
     */
    static #index(context) {
        const index = {
            order: new Map(),
            components: new Map(),
            byComponent: new Map(),
            bySymbol: new Map(),
            symbols: new Map()
        }
        const add = (map, key, element) => {
            if (!key) return
            if (!map.has(key)) map.set(key, [])
            map.get(key).push(element)
        }
        const loosePorts = []
        for (const [position, element] of context.elements.entries()) {
            const type = element?.type
            if (type === 'schematic_component') {
                add(
                    index.components,
                    Utils.text(element.source_component_id),
                    element
                )
            }
            if (type === 'schematic_symbol') {
                index.symbols.set(
                    Utils.text(element.schematic_symbol_id),
                    element
                )
            }
            const isPort = type === 'schematic_port'
            if (!isPort && !Shapes.isShape(element)) continue
            const componentId = Utils.text(element.schematic_component_id)
            const symbolId = Utils.text(element.schematic_symbol_id)
            index.order.set(element, position)
            add(index.byComponent, componentId, element)
            add(index.bySymbol, symbolId, element)
            if (isPort && !componentId && !symbolId) loosePorts.push(element)
        }
        for (const port of loosePorts) {
            add(
                index.byComponent,
                CircuitJsonKicadProjectSchematicParts.#onlyComponentId(
                    context,
                    index,
                    port
                ),
                port
            )
        }
        return index
    }

    /**
     * Resolves the component of a port that names only its source port.
     * @param {object} context Export context.
     * @param {object} index Rows of the document.
     * @param {object} port Schematic port row.
     * @returns {string}
     */
    static #onlyComponentId(context, index, port) {
        const sourcePort = context.sourcePorts.byId.get(
            Utils.text(port.source_port_id)
        )
        const components =
            index.components.get(Utils.text(sourcePort?.source_component_id)) ||
            []
        return components.length === 1
            ? Utils.text(components[0].schematic_component_id)
            : ''
    }

    /**
     * Groups the units of one source component into parts. They belong to one
     * part, unless its reference still lacks a number, such as `R` or `R?`:
     * then every unit is a part that waits for its own. A number can have
     * letters behind it, such as `U3A`. A unit that only repeats pins of the
     * ones before it is the same part once more.
     * @param {object} row Component row.
     * @param {object[]} units Units in the order of the document.
     * @returns {object[][]}
     */
    static #groups(row, units) {
        const symbolIds = new Set(
            units.map(({ component }) =>
                Utils.text(component?.schematic_symbol_id)
            )
        )
        // Units that name the same symbol are the pieces of it.
        if (symbolIds.size === 1 && !symbolIds.has('')) return [units]
        if (!/\d[^?]*$/u.test(row.referenceDesignator)) {
            return units.map((unit) => [unit])
        }
        const drawn = new Set()
        const isRepeated = ({ pins }) => {
            const numbers = pins.map(({ number }) => number)
            const isKnown =
                numbers.length > 0 &&
                numbers.every((number) => number && drawn.has(number))
            numbers.forEach((number) => drawn.add(number))
            return isKnown
        }
        const repeated = units.filter(isRepeated)
        return [
            units.filter((unit) => !repeated.includes(unit)),
            ...repeated.map((unit) => [unit])
        ]
    }

    /**
     * Builds one part.
     * @param {object} document Rows of the document and how to read them.
     * @param {object} row Component row.
     * @param {object[]} units Units of the part.
     * @returns {object}
     */
    static #part(document, row, units) {
        const reference = row.referenceDesignator || row.reference
        const value = CircuitJsonKicadProjectSchematicParts.#value(
            row,
            units.map(({ component }) => component)
        )
        const { sourcePorts } = document.context
        const hasSourcePorts = Boolean(
            sourcePorts.byComponentId.get(row.sourceId)?.length
        )
        // Without places for its pins, a part cannot be drawn as it is.
        const isStandIn = units.every(
            ({ symbol, pins, shapes, texts }) =>
                !pins.length &&
                (hasSourcePorts
                    ? !(symbol && shapes.length)
                    : !shapes.length && !texts.length)
        )
        const numbers = isStandIn
            ? null
            : CircuitJsonKicadProjectSchematicParts.#unitNumbers(
                  units,
                  reference
              )
        const drawings = isStandIn
            ? [
                  {
                      ...units[0],
                      shapes: units.flatMap((unit) => unit.shapes),
                      texts: units.flatMap((unit) => unit.texts)
                  }
              ]
            : units
        return {
            row,
            reference,
            value,
            isStandIn,
            hasLetters: numbers !== null,
            units: drawings
                .map((unit, index) => ({
                    ...unit,
                    ...CircuitJsonKicadProjectSchematicParts.#fields(
                        unit.texts,
                        {
                            ...row,
                            schematicComponent:
                                unit.component || row.schematicComponent
                        },
                        { reference, value },
                        numbers?.[index] ?? 0
                    ),
                    // The rows of a component without a symbol lie in place.
                    rotation: isStandIn || unit.symbol ? unit.rotation : 0,
                    number: numbers?.[index] ?? index + 1
                }))
                .toSorted((left, right) => left.number - right.number)
        }
    }

    /**
     * Builds one unit.
     * @param {object} document Rows of the document and how to read them.
     * @param {object} row Component row.
     * @param {object | null} component Schematic component row.
     * @param {{ x: number, y: number }} fallbackPlace Place of a unit without one.
     * @returns {object}
     */
    static #unit(document, row, component, fallbackPlace) {
        const { context, rows } = document
        const symbol = CircuitJsonKicadProjectSchematicParts.#symbol(
            rows,
            component,
            row
        )
        const own = CircuitJsonKicadProjectSchematicParts.#ownRows(
            rows,
            component,
            symbol
        )
        const drawing = own.filter((element) => Shapes.isShape(element))
        const texts = drawing.filter(
            (element) => element.type === 'schematic_text'
        )
        const shapes = drawing.filter(
            (element) => element.type !== 'schematic_text'
        )
        const center = Utils.point(component)
        const symbolCenter = Utils.point(symbol)
        const statedOrigin = Utils.point(component?.origin)
        const place = (!symbolCenter && statedOrigin) || center || fallbackPlace
        const size = CircuitJsonKicadProjectSchematicParts.#size(
            symbol,
            component
        )
        const box =
            Extent.bounds(shapes) ||
            (size &&
                Extent.bounds([
                    {
                        type: 'schematic_rect',
                        center: symbolCenter || center || place,
                        ...size
                    }
                ]))
        const pins = Pins.read(
            context,
            CircuitJsonKicadProjectSchematicParts.#ports(own, symbol),
            {
                lines: shapes.filter(({ type }) => type === 'schematic_line'),
                box,
                standAtSymbol: !symbol && document.standAtSymbol
            }
        )
        const pinLines = new Set(pins.map((pin) => pin.line))

        return {
            component,
            symbol,
            rotation: component?.rotation || 0,
            place,
            origin: symbolCenter || place,
            pins,
            shapes: [
                ...shapes.filter((shape) => !pinLines.has(shape)),
                ...pins.map((pin) => pin.stem).filter(Boolean)
            ],
            texts,
            size,
            bounds: box,
            // Rows that state the lines of their pins hold the whole drawing,
            // and so do texts without pins. Others leave the box to the reader.
            isDrawn:
                Boolean(shapes.length) ||
                (pins.length
                    ? !symbol && document.standAtSymbol
                    : Boolean(texts.length)),
            isLabelled: CircuitJsonKicadProjectSchematicParts.#isLabelled(
                component,
                drawing
            )
        }
    }

    /**
     * Finds the symbol that draws a component. A component may name it, or its
     * drawing rows do.
     * @param {object} rows Rows of the document.
     * @param {object | null} component Schematic component row.
     * @param {object} row Component row.
     * @returns {object | null}
     */
    static #symbol(rows, component, row) {
        const linked = (
            rows.byComponent.get(
                Utils.text(component?.schematic_component_id)
            ) || []
        ).find(
            (element) =>
                element.type !== 'schematic_port' && element.schematic_symbol_id
        )
        return (
            rows.symbols.get(
                Utils.text(
                    component?.schematic_symbol_id ||
                        linked?.schematic_symbol_id
                )
            ) ||
            (component ? null : row.schematicSymbol) ||
            null
        )
    }

    /**
     * Collects the rows that draw a component, in the order of the document.
     * The rows of a symbol that no component owns belong to all of its
     * components, and a component without rows shows those of the first one.
     * @param {object} rows Rows of the document.
     * @param {object | null} component Schematic component row.
     * @param {object | null} symbol Schematic symbol row.
     * @returns {object[]}
     */
    static #ownRows(rows, component, symbol) {
        const componentId = Utils.text(component?.schematic_component_id)
        const own = rows.byComponent.get(componentId) || []
        const symbolId = Utils.text(symbol?.schematic_symbol_id)
        if (!symbolId) return own

        const symbolRows = rows.bySymbol.get(symbolId) || []
        const ownerId = symbolRows.some(
            (element) =>
                Utils.text(element.schematic_component_id) === componentId
        )
            ? componentId
            : Utils.text(symbolRows[0]?.schematic_component_id)
        return [
            ...new Set([
                ...own,
                ...symbolRows.filter((element) =>
                    ['', ownerId].includes(
                        Utils.text(element.schematic_component_id)
                    )
                )
            ])
        ].toSorted(
            (left, right) => rows.order.get(left) - rows.order.get(right)
        )
    }

    /**
     * Selects the ports of a unit. The ports of a symbol replace those of its
     * component, and a port with a label replaces the same one without.
     * @param {object[]} own Rows of the unit.
     * @param {object | null} symbol Schematic symbol row.
     * @returns {object[]}
     */
    static #ports(own, symbol) {
        const ports = own.filter((element) => element.type === 'schematic_port')
        const symbolId = Utils.text(symbol?.schematic_symbol_id)
        const symbolPorts = symbolId
            ? ports.filter(
                  (port) => Utils.text(port.schematic_symbol_id) === symbolId
              )
            : []
        const candidates = symbolPorts.length ? symbolPorts : ports
        const key = (port) =>
            Utils.text(port.source_port_id) ||
            Utils.text(port.pin_number ?? port.pinNumber)
        const hasLabel = (port) => port.display_pin_label !== undefined
        const labelled = new Set(candidates.filter(hasLabel).map(key))
        const number = (port) =>
            Utils.number(port.pin_number ?? port.pinNumber, 0)
        return candidates
            .filter((port) => hasLabel(port) || !labelled.has(key(port)))
            .toSorted((left, right) => number(left) - number(right))
    }

    /**
     * Reads the size that a symbol or a component states.
     * @param {object | null} symbol Schematic symbol row.
     * @param {object | null} component Schematic component row.
     * @returns {{ width: number, height: number } | null}
     */
    static #size(symbol, component) {
        for (const candidate of [symbol, component?.size, component]) {
            const width = Utils.number(candidate?.width, 0)
            const height = Utils.number(candidate?.height, 0)
            if (width > 0 && height > 0) return { width, height }
        }
        return null
    }

    /**
     * Tells whether a reader sees the name of a component that no text row
     * writes. A component without a drawing of its own gets one.
     * @param {object | null} component Schematic component row.
     * @param {object[]} drawing Shapes and texts of the component.
     * @returns {boolean}
     */
    static #isLabelled(component, drawing) {
        return typeof component?.show_label === 'boolean'
            ? component.show_label
            : !drawing.length
    }

    /**
     * Resolves the value of a part. The sheet shows the one that the component
     * states.
     * @param {object} row Component row.
     * @param {(object | null)[]} components Schematic components of the part.
     * @returns {string}
     */
    static #value(row, components) {
        const shown = components
            .map((component) =>
                Utils.text(component?.symbol_display_value).trim()
            )
            .find(Boolean)
        const stated = Metadata.symbolProperties(row).find(
            ({ name }) => name.toLowerCase() === 'value'
        )
        return shown || (stated?.value ?? Utils.text(row.value).trim())
    }

    /**
     * Finds the texts that show the fields of a part. KiCad writes them as
     * fields of the symbol, so they are no texts of its drawing. A text may name
     * its field. Others are known by their words, which two fields can share.
     * @param {object[]} texts Text rows of a unit.
     * @param {object} row Component row.
     * @param {{ reference: string, value: string }} part Reference and value of the part.
     * @param {number} unitNumber Unit that the letters behind the reference name, or zero.
     * @returns {{ fieldTexts: Map<string, object>, texts: object[] }} Texts of the fields by lower-case name, and the others.
     */
    static #fields(texts, row, { reference, value }, unitNumber) {
        const properties = Metadata.symbolProperties(row).map((property) => ({
            ...property,
            name: property.name.toLowerCase()
        }))
        const hidden = new Set(
            properties
                .filter((property) => property.hidden === true)
                .map(({ name }) => name)
        )
        const fieldTexts = new Map()
        const free = new Set(texts)
        const kind = (element) =>
            Utils.text(element.source_text_kind).trim().toLowerCase()
        const assign = (name, isShownBy) => {
            const text = hidden.has(name)
                ? null
                : [...free].find((element) => kind(element) === name) ||
                  [...free].find(
                      (element) => !kind(element) && isShownBy(element)
                  )
            if (!text) return
            fieldTexts.set(name, text)
            free.delete(text)
        }
        const shows = (content) => (element) =>
            content !== '' &&
            CircuitJsonKicadProjectSchematicParts.#content(element) === content

        assign('reference', shows(reference))
        if (unitNumber && !fieldTexts.size) {
            assign(
                'reference',
                (element) =>
                    CircuitJsonKicadProjectSchematicParts.#unitNumber(
                        element,
                        reference
                    ) === unitNumber
            )
        }
        assign('value', shows(value))
        for (const { name, value: content, hidden: isHidden } of properties) {
            if (isHidden !== false || fieldTexts.has(name)) continue
            assign(name, shows(content.trim()))
        }
        return { fieldTexts, texts: [...free] }
    }

    /**
     * Reads the numbers of the units from the letters behind their reference.
     * A reference without a number is only a prefix, and other texts may start
     * with it. The units of such a part stand in their order, and all of them
     * have letters.
     * @param {{ texts: object[] }[]} units Units of one part.
     * @param {string} reference Reference of the part.
     * @returns {number[] | null}
     */
    static #unitNumbers(units, reference) {
        const isPrefix = !/\d$/u.test(reference)
        const numbers = []
        for (const { texts } of units) {
            const least = isPrefix ? (numbers.at(-1) ?? 0) : 0
            const candidates = texts
                .map((element) =>
                    CircuitJsonKicadProjectSchematicParts.#unitNumber(
                        element,
                        reference
                    )
                )
                .filter((number) => number > least)
            if (!candidates.length) return null
            numbers.push(isPrefix ? Math.min(...candidates) : candidates[0])
        }
        const isDistinct = new Set(numbers).size === numbers.length
        return isDistinct && !(isPrefix && units.length < 2) ? numbers : null
    }

    /**
     * Returns the number of the unit that a text names with one or two letters
     * behind the reference: 1 for U1A and 27 for U1AA.
     * @param {object} element Text row.
     * @param {string} reference Reference of the part.
     * @returns {number} Zero without letters.
     */
    static #unitNumber(element, reference) {
        const text = CircuitJsonKicadProjectSchematicParts.#content(element)
        const letters =
            reference && text.startsWith(reference)
                ? text.slice(reference.length)
                : ''
        if (!/^[A-Z]{1,2}$/u.test(letters)) return 0
        return [...letters].reduce(
            (number, letter) =>
                number * LETTERS_IN_ALPHABET +
                letter.codePointAt(0) -
                'A'.codePointAt(0) +
                1,
            0
        )
    }

    /**
     * Returns the text of a text row.
     * @param {object} element Text row.
     * @returns {string}
     */
    static #content(element) {
        return Utils.text(element.text || element.value).trim()
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicParts.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicParts)
