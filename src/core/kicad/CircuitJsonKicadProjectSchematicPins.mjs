// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

import { CircuitJsonKicadProjectSchematicSegment as Segment } from './CircuitJsonKicadProjectSchematicSegment.mjs'
import { CircuitJsonKicadProjectSchematicTransform as SchematicTransform } from './CircuitJsonKicadProjectSchematicTransform.mjs'
import { CircuitJsonKicadProjectUtils as Utils } from './CircuitJsonKicadProjectUtils.mjs'

const DEFAULT_LENGTH = 2.54
// KiCad stores a tilde for a pin without a name.
const NO_NAME = '~'
// Labels of the pins of a package, such as 7, pin7, or the ball A3.
const PACKAGE_LABEL = /^(?:pin\d+|\d+|[A-Z]+[1-9]\d*)$/u
// Rounding must not separate a line from the pin it draws.
const SMALLEST_STEP = 0.001
// The angle of a KiCad pin points from its connection to the symbol.
const DIRECTIONS = Object.freeze({
    left: { x: -1, down: 0, angle: 0 },
    right: { x: 1, down: 0, angle: 180 },
    up: { x: 0, down: -1, angle: 270 },
    down: { x: 0, down: 1, angle: 90 }
})
const COUNTER_CLOCKWISE = Object.freeze(['right', 'up', 'left', 'down'])
const DIRECTION_NAMES = new Map([
    ['left', 'left'],
    ['west', 'left'],
    ['right', 'right'],
    ['east', 'right'],
    ['up', 'up'],
    ['top', 'up'],
    ['north', 'up'],
    ['down', 'down'],
    ['bottom', 'down'],
    ['south', 'down']
])
const PIN_TYPES = new Map([
    ['input', 'input'],
    ['output', 'output'],
    ['passive', 'passive'],
    ['bidirectional', 'bidirectional'],
    ['bidi', 'bidirectional'],
    ['power_in', 'power_in'],
    ['power', 'power_in'],
    ['power_out', 'power_out']
])

/**
 * Reads the pins of a symbol from its schematic ports. KiCad places a pin where
 * a wire connects and draws its line from there to the symbol. A port stands
 * at the same end, unless the sheet states how long its pins are: such a port
 * stands at the symbol, and its pin runs outward.
 */
export class CircuitJsonKicadProjectSchematicPins {
    /**
     * Tells whether the ports of placed symbols stand at the symbol.
     * @param {object[]} elements CircuitJSON rows.
     * @returns {boolean}
     */
    static standAtSymbol(elements) {
        return elements.some(
            (element) =>
                element?.type === 'schematic_port' &&
                Utils.text(element.schematic_component_id) !== '' &&
                Utils.text(element.schematic_symbol_id) === '' &&
                Utils.number(element.pin_length, 0) > 0
        )
    }

    /**
     * Reads the pins of one symbol.
     * @param {object} context Export context.
     * @param {object[]} ports Schematic ports of the symbol.
     * @param {{ lines?: object[], box?: { minX: number, minY: number, maxX: number, maxY: number } | null, standAtSymbol?: boolean }} [drawing] Drawing of the symbol.
     * @returns {{ sourcePortId: string, point: { x: number, y: number }, direction: string, length: number, number: string, isNumbered: boolean, name: string, label: string | undefined, type: string, shape: string, isHidden: boolean, line: object | null, stem: object | null }[]} Pins, their points in the rows and their lengths in millimeters.
     */
    static read(context, ports, drawing = {}) {
        const rows = CircuitJsonKicadProjectSchematicPins.#rows(context, ports)
        const lines = drawing.standAtSymbol
            ? new Map()
            : CircuitJsonKicadProjectSchematicPins.#lines(
                  rows,
                  drawing.lines || [],
                  SchematicTransform.forContext(context).isYDown
              )
        return rows.map((row) =>
            CircuitJsonKicadProjectSchematicPins.#pin(
                context,
                row,
                lines.get(row) || null,
                drawing
            )
        )
    }

    /**
     * Builds the KiCad node of one pin.
     * @param {object} pin Pin of a symbol.
     * @param {{ x: number, y: number }} point Place of the pin in the symbol.
     * @returns {Array}
     */
    static node(pin, point) {
        return [
            'pin',
            pin.type,
            pin.shape,
            ['at', point.x, point.y, DIRECTIONS[pin.direction].angle],
            ['length', pin.length],
            ...(pin.isHidden ? ['hide'] : []),
            ['name', pin.name || NO_NAME],
            ['number', pin.number]
        ]
    }

    /**
     * Returns the end of a pin at the symbol.
     * @param {object} pin Pin of a symbol.
     * @param {{ x: number, y: number }} point Place of the pin in the symbol, where `y` counts up.
     * @returns {{ x: number, y: number }}
     */
    static innerEnd(pin, point) {
        const { x, down } = DIRECTIONS[pin.direction]
        return {
            x: Utils.round(point.x - x * pin.length),
            y: Utils.round(point.y + down * pin.length)
        }
    }

    /**
     * Returns the direction of a pin after its symbol was turned. KiCad turns
     * symbols counter-clockwise.
     * @param {string} direction Direction in the symbol.
     * @param {unknown} rotation Rotation of the symbol in degrees.
     * @returns {string}
     */
    static turned(direction, rotation) {
        const quarters = Math.round(Utils.number(rotation, 0) / 90)
        const index = COUNTER_CLOCKWISE.indexOf(direction) + quarters
        return COUNTER_CLOCKWISE.at(index % COUNTER_CLOCKWISE.length)
    }

    /**
     * Tells which texts of the pins a symbol hides. A port states the text that
     * is drawn at its pin: the name, or the number where no name is shown. A
     * number that no row states is not drawn either.
     * @param {object[]} pins Pins of one symbol.
     * @returns {{ hidesNames: boolean, hidesNumbers: boolean }}
     */
    static hiddenTexts(pins) {
        const drawn = pins.filter((pin) => !pin.isHidden)
        const labelled = drawn.filter((pin) => pin.label !== undefined)
        const named = labelled.filter((pin) => pin.name)
        // A pin that shows its name does not tell whether it has a number.
        const others = labelled.filter(
            (pin) => pin.isNumbered && !(pin.name && pin.label === pin.name)
        )
        const isEvery = (list, test) => list.length > 0 && list.every(test)
        return {
            hidesNames: isEvery(named, (pin) => pin.label !== pin.name),
            hidesNumbers: isEvery(others, (pin) => pin.label === '')
        }
    }

    /**
     * Numbers the pins of a part that no sheet draws. Those without a number
     * get a free one, as the pads of its footprint do.
     * @param {object[]} sourcePorts Source ports of the part.
     * @returns {string[]}
     */
    static standInNumbers(sourcePorts) {
        const stated = sourcePorts.map((sourcePort) =>
            CircuitJsonKicadProjectSchematicPins.#statedNumber({}, sourcePort)
        )
        const used = new Set(stated)
        return stated.map((number, index) => {
            if (number) return number
            let free = index + 1
            while (used.has(String(free))) free += 1
            used.add(String(free))
            return String(free)
        })
    }

    /**
     * Collects what the ports of a symbol state. Several pins may stand at the
     * same place, but a port that repeats another one there is the same pin.
     * @param {object} context Export context.
     * @param {object[]} ports Schematic ports.
     * @returns {{ port: object, sourcePort: object | null, center: { x: number, y: number }, label: string | undefined }[]}
     */
    static #rows(context, ports) {
        const rows = new Map()
        for (const port of ports) {
            const center = Utils.point(
                port.center || port.position || port.anchor_position || port
            )
            if (!center) continue
            const label =
                typeof port.display_pin_label === 'string'
                    ? port.display_pin_label.trim()
                    : undefined
            const identity =
                Utils.text(port.source_port_id) ||
                Utils.text(port.pin_number ?? port.pinNumber) ||
                label ||
                Utils.text(port.name)
            rows.set(JSON.stringify([center.x, center.y, identity]), {
                port,
                sourcePort:
                    context.sourcePorts.byId.get(
                        Utils.text(port.source_port_id)
                    ) || null,
                center,
                label
            })
        }
        return [...rows.values()]
    }

    /**
     * Reads the number of a pin. A port without a numeric one keeps the label
     * of the package, such as the ball A3, as its only hint or among others.
     * A name alone does not tell, because KiCad has pins without a number.
     * @param {object} port Schematic port row.
     * @param {object | null} sourcePort Source port row.
     * @returns {string}
     */
    static #statedNumber(port, sourcePort) {
        const number = Utils.text(
            port.pin_number ??
                port.pinNumber ??
                sourcePort?.pin_number ??
                sourcePort?.pinNumber
        )
        if (number) return number
        const hints = (
            Array.isArray(sourcePort?.port_hints) ? sourcePort.port_hints : []
        )
            .map((hint) => Utils.text(hint).trim())
            .filter(Boolean)
        const label =
            hints.length === 1
                ? hints[0]
                : hints.find((text) => PACKAGE_LABEL.test(text))
        return Utils.text(label).replace(/^pin(?=\d+$)/u, '')
    }

    /**
     * Finds the line that draws each pin. It starts at the port and runs to the
     * symbol, and no line draws two pins. Hidden pins often lie below a drawn
     * one, so ports with a text come first.
     * @param {object[]} rows Ports of one symbol.
     * @param {object[]} elements Lines of the symbol.
     * @param {boolean} isYDown Whether `y` counts down in the rows.
     * @returns {Map<object, { element: object, direction: string, length: number }>}
     */
    static #lines(rows, elements, isYDown) {
        const free = new Map(
            elements.map((element) => [element, Segment.ends(element)])
        )
        const lines = new Map()
        const isSilent = ({ label }) => Number(label === '')
        for (const row of rows.toSorted((a, b) => isSilent(a) - isSilent(b))) {
            const line = CircuitJsonKicadProjectSchematicPins.#line(
                row,
                free,
                isYDown
            )
            if (!line) continue
            lines.set(row, line)
            free.delete(line.element)
        }
        return lines
    }

    /**
     * Finds the line that draws one pin. A hidden pin has none. Where it stands
     * at the body, a line that starts there belongs to the body.
     * @param {object} row Port of the pin.
     * @param {Map<object, object | null>} lines Lines with their ends.
     * @param {boolean} isYDown Whether `y` counts down in the rows.
     * @returns {{ element: object, direction: string, length: number } | null}
     */
    static #line({ port, center, label }, lines, isYDown) {
        const stated = CircuitJsonKicadProjectSchematicPins.#direction(port)
        const isSilentAtBody =
            label === '' &&
            Utils.number(port.distance_from_component_edge) === 0
        const isAtPort = (point) =>
            Math.abs(point.x - center.x) <= SMALLEST_STEP &&
            Math.abs(point.y - center.y) <= SMALLEST_STEP
        for (const [element, ends] of lines) {
            if (!ends) continue
            for (const [outer, inner] of [
                [ends.start, ends.end],
                [ends.end, ends.start]
            ]) {
                if (!isAtPort(outer)) continue
                if (isSilentAtBody && !isAtPort(inner)) continue
                // A pin without a length still has its line.
                const direction = isAtPort(inner)
                    ? stated
                    : CircuitJsonKicadProjectSchematicPins.#directionOf(
                          { x: outer.x - inner.x, y: outer.y - inner.y },
                          isYDown
                      )
                if (!direction || (stated && stated !== direction)) continue
                return {
                    element,
                    direction,
                    length: Math.hypot(outer.x - inner.x, outer.y - inner.y)
                }
            }
        }
        return null
    }

    /**
     * Builds one pin. A pin whose rows state no number has none in KiCad
     * either, because a made-up one could name another pin or pad.
     * @param {object} context Export context.
     * @param {object} row Port of the pin with everything it states.
     * @param {{ element: object, direction: string, length: number } | null} line Line that draws the pin.
     * @param {object} drawing Drawing of the symbol.
     * @returns {object}
     */
    static #pin(context, { port, sourcePort, center, label }, line, drawing) {
        const transform = SchematicTransform.forContext(context)
        const number = CircuitJsonKicadProjectSchematicPins.#statedNumber(
            port,
            sourcePort
        )
        const direction =
            CircuitJsonKicadProjectSchematicPins.#direction(port) ||
            line?.direction ||
            CircuitJsonKicadProjectSchematicPins.#sideOf(
                center,
                drawing.box,
                transform.isYDown
            )
        const stem = Utils.number(
            port.sch_stem_length ?? port.schStemLength ?? port.stem_length,
            0
        )
        const stated = Utils.number(port.length ?? port.pin_length, stem)
        const moved = (length) =>
            CircuitJsonKicadProjectSchematicPins.#moved(
                center,
                direction,
                length,
                transform.isYDown
            )
        const outer = drawing.standAtSymbol ? moved(stated) : center

        return {
            sourcePortId: Utils.text(port.source_port_id),
            point: outer,
            direction,
            length: drawing.standAtSymbol
                ? CircuitJsonKicadProjectSchematicPins.#distance(
                      transform,
                      center,
                      outer
                  )
                : CircuitJsonKicadProjectSchematicPins.#length(
                      transform,
                      stated || line?.length,
                      port,
                      center,
                      direction,
                      drawing.box
                  ),
            number,
            isNumbered: number !== '',
            name: CircuitJsonKicadProjectSchematicPins.#name(
                [label, port.name, sourcePort?.name],
                number
            ),
            label,
            type:
                PIN_TYPES.get(
                    Utils.text(
                        port.pin_type || port.electrical_type
                    ).toLowerCase()
                ) || 'passive',
            shape: port.is_drawn_with_inversion_circle ? 'inverted' : 'line',
            // A pin that is drawn has a line or at least a text.
            isHidden: label === '' && !line && !stated,
            line: line?.element || null,
            stem:
                stem > 0
                    ? CircuitJsonKicadProjectSchematicPins.#stemRow(
                          port,
                          center,
                          moved(-stem)
                      )
                    : null
        }
    }

    /**
     * Builds the row of a stem that a port asks for.
     * @param {object} port Schematic port row.
     * @param {{ x: number, y: number }} start Place of the port.
     * @param {{ x: number, y: number }} end End of the stem at the symbol.
     * @returns {object}
     */
    static #stemRow(port, start, end) {
        return {
            type: 'schematic_line',
            x1: start.x,
            y1: start.y,
            x2: end.x,
            y2: end.y,
            stroke_width:
                port.sch_stem_width ??
                port.schStemWidth ??
                port.stem_width ??
                port.stroke_width
        }
    }

    /**
     * Resolves the length of a pin whose port stands at the connection.
     * @param {object} transform Schematic transform.
     * @param {number | undefined} drawn Stated or drawn length.
     * @param {object} port Schematic port row.
     * @param {{ x: number, y: number }} center Place of the port.
     * @param {string} direction Direction the pin faces.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number } | null | undefined} box Box of the symbol.
     * @returns {number} Length in millimeters.
     */
    static #length(transform, drawn, port, center, direction, box) {
        const stated = drawn || Utils.number(port.distance_from_component_edge)
        if (stated > 0) return transform.length(stated)
        if (!box) return DEFAULT_LENGTH
        const { x } = DIRECTIONS[direction]
        const distance = x
            ? Math.max(box.minX - center.x, center.x - box.maxX)
            : Math.max(box.minY - center.y, center.y - box.maxY)
        return distance > SMALLEST_STEP ? transform.length(distance) : 0
    }

    /**
     * Returns the direction a pin faces, as a reader sees it.
     * @param {object} port Schematic port row.
     * @returns {string}
     */
    static #direction(port) {
        const stated =
            port.facing_direction ||
            port.facingDirection ||
            port.side_of_component ||
            port.side
        return DIRECTION_NAMES.get(Utils.text(stated).toLowerCase()) || ''
    }

    /**
     * Returns the direction of a vector along one axis.
     * @param {{ x: number, y: number }} vector Vector in the rows.
     * @param {boolean} isYDown Whether `y` counts down in the rows.
     * @returns {string} Nothing for a slanted vector or one without a length.
     */
    static #directionOf(vector, isYDown) {
        const isFlat = Math.abs(vector.y) <= SMALLEST_STEP
        const isUpright = Math.abs(vector.x) <= SMALLEST_STEP
        if (isFlat === isUpright) return ''
        if (isFlat) return vector.x < 0 ? 'left' : 'right'
        return vector.y < 0 === isYDown ? 'up' : 'down'
    }

    /**
     * Returns the side of a symbol on which a port without a direction stands.
     * @param {{ x: number, y: number }} center Place of the port.
     * @param {{ minX: number, minY: number, maxX: number, maxY: number } | null | undefined} box Box of the symbol.
     * @param {boolean} isYDown Whether `y` counts down in the rows.
     * @returns {string}
     */
    static #sideOf(center, box, isYDown) {
        if (!box) return 'left'
        const sides = {
            left: box.minX - center.x,
            right: center.x - box.maxX,
            [isYDown ? 'up' : 'down']: box.minY - center.y,
            [isYDown ? 'down' : 'up']: center.y - box.maxY
        }
        return Object.keys(sides).reduce((best, side) =>
            sides[side] > sides[best] ? side : best
        )
    }

    /**
     * Moves a point into a direction.
     * @param {{ x: number, y: number }} point Point in the rows.
     * @param {string} direction Direction as a reader sees it.
     * @param {number} length Length in the rows.
     * @param {boolean} isYDown Whether `y` counts down in the rows.
     * @returns {{ x: number, y: number }}
     */
    static #moved(point, direction, length, isYDown) {
        const { x, down } = DIRECTIONS[direction]
        return {
            x: Utils.round(point.x + x * length),
            y: Utils.round(point.y + down * length * (isYDown ? 1 : -1))
        }
    }

    /**
     * Returns the distance of two points on the sheet in millimeters.
     * @param {object} transform Schematic transform.
     * @param {{ x: number, y: number }} from First point in the rows.
     * @param {{ x: number, y: number }} to Second point in the rows.
     * @returns {number}
     */
    static #distance(transform, from, to) {
        const { x, y } = transform.localPoint(from, to)
        return Utils.round(Math.abs(x) + Math.abs(y))
    }

    /**
     * Resolves the name of a pin. A text that repeats the number stands for a
     * hidden or missing name.
     * @param {unknown[]} candidates Texts from the most specific one on.
     * @param {string} number Number of the pin.
     * @returns {string}
     */
    static #name(candidates, number) {
        return (
            candidates
                .map((candidate) => Utils.text(candidate).trim())
                .find((text) => text && text !== number && text !== NO_NAME) ||
            ''
        )
    }
}

Object.freeze(CircuitJsonKicadProjectSchematicPins.prototype)
Object.freeze(CircuitJsonKicadProjectSchematicPins)
