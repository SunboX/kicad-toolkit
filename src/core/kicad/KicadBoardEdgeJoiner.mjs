// SPDX-FileCopyrightText: 2026 André Fiedler
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * @typedef {{ x: number, y: number }} Point
 * @typedef {{ start: Point, end: Point, points: Point[] }} Piece Open piece of an edge with points along its way.
 * @typedef {{ piece: Piece, isReversed: boolean }} Link Piece within a chain, reversed when the chain runs from its end to its start.
 * @typedef {{ links: Link[], isClosed: boolean }} Chain
 */

/**
 * Joins the pieces of a board edge into chains, as KiCad does: a piece goes on
 * with the nearest free end. A chain that comes back to a place where it has
 * been closes there. Pieces that lead nowhere are joined on their own, so that
 * loose lines do not open an edge.
 */
export class KicadBoardEdgeJoiner {
    /**
     * KiCad joins pieces of the board edge over gaps up to this size, with a
     * little room for rounding in millimeters.
     */
    static MAX_GAP_MM = 0.01 + 1e-9

    /** Both ends of all pieces from left to right, so few must be measured. */
    #ends

    /** Largest gap that still joins two pieces. */
    #maxGap

    /** Pieces to join. */
    #pieces

    /** Pieces that belong to a chain already. */
    #used = new Set()

    /**
     * Joins pieces into chains. Those of pieces that lead nowhere come last.
     * @param {Piece[]} pieces Pieces in any order and direction.
     * @param {number} [maxGap] Largest gap between two pieces.
     * @returns {Chain[]}
     */
    static join(pieces, maxGap = KicadBoardEdgeJoiner.MAX_GAP_MM) {
        const loose = new KicadBoardEdgeJoiner(pieces, maxGap).#loosePieces()
        return [
            pieces.filter((piece) => !loose.has(piece)),
            pieces.filter((piece) => loose.has(piece))
        ].flatMap((group) => {
            const joiner = new KicadBoardEdgeJoiner(group, maxGap)
            return group.flatMap((piece) =>
                joiner.#used.has(piece) ? [] : joiner.#follow(piece)
            )
        })
    }

    /**
     * Sorts the ends of pieces.
     * @param {Piece[]} pieces Pieces.
     * @param {number} maxGap Largest gap between two pieces.
     */
    constructor(pieces, maxGap) {
        this.#maxGap = maxGap
        this.#pieces = pieces
        this.#ends = pieces
            .flatMap((piece, index) => [
                { piece, isReversed: false, point: piece.start, rank: index },
                { piece, isReversed: true, point: piece.end, rank: index + 0.5 }
            ])
            .sort((first, second) => first.point.x - second.point.x)
    }

    /**
     * Finds the pieces that lead nowhere: those with an end that no other piece
     * takes up, and then those that only such pieces take up.
     * @returns {Set<Piece>}
     */
    #loosePieces() {
        const loose = new Set()
        const open = [...this.#pieces]
        while (open.length) {
            const piece = open.pop()
            if (loose.has(piece)) continue

            const others = [piece.start, piece.end].map((point) =>
                this.#endsAt(point)
                    .map((end) => end.piece)
                    .filter((other) => other !== piece && !loose.has(other))
            )
            const isHeld =
                others.every(({ length }) => length) || this.#isClosed(piece)
            if (isHeld) continue

            loose.add(piece)
            open.push(...others.flat())
        }
        return loose
    }

    /**
     * Follows a piece in both directions.
     * @param {Piece} piece First piece.
     * @returns {Chain[]} Chain of the piece after those that closed on the way.
     */
    #follow(piece) {
        const chains = []
        let links = [{ piece, isReversed: false }]
        this.#used.add(piece)

        let isClosed = this.#extend(links, chains)
        if (!isClosed) {
            // Nothing goes on here, but there may be more before the piece.
            links = KicadBoardEdgeJoiner.#turn(links)
            isClosed = this.#extend(links, chains)
            links = KicadBoardEdgeJoiner.#turn(links)
        }
        return [...chains, { links, isClosed }]
    }

    /**
     * Appends pieces to the end of a chain for as long as there are some.
     * @param {Link[]} links Chain to extend.
     * @param {Chain[]} closed Takes the parts that close before the chain ends.
     * @returns {boolean} Whether the chain came back to its start.
     */
    #extend(links, closed) {
        const places = new Map(links.map(({ piece }, place) => [piece, place]))
        for (;;) {
            const { next, joint } = this.#search(links, places)
            if (joint?.distance <= (next?.distance ?? Infinity)) {
                if (joint.place === 0) return true

                const loop = links.splice(joint.place)
                for (const { piece } of loop) places.delete(piece)
                closed.push({ links: loop, isClosed: true })
                continue
            }
            if (!next) return false

            this.#used.add(next.piece)
            places.set(next.piece, links.length)
            links.push({ piece: next.piece, isReversed: next.isReversed })
        }
    }

    /**
     * Looks around the end of a chain for the nearest free end, and for the
     * nearest place where the chain has been. Of several free ends at the same
     * distance the one of the first piece counts.
     * @param {Link[]} links Chain.
     * @param {Map<Piece, number>} places Place of each piece in the chain.
     * @returns {{ next: { piece: Piece, isReversed: boolean, distance: number } | null, joint: { place: number, distance: number } | null }}
     */
    #search(links, places) {
        let next = null
        let joint = null
        for (const end of this.#endsAt(
            KicadBoardEdgeJoiner.#endOf(links.at(-1))
        )) {
            const { distance } = end
            if (!this.#used.has(end.piece)) {
                const isNearer =
                    !next ||
                    distance < next.distance ||
                    (distance === next.distance && end.rank < next.rank)
                if (isNearer) next = end
            } else if (places.has(end.piece)) {
                const link = places.get(end.piece)
                const isBehind = end.isReversed !== links[link].isReversed
                const place = isBehind ? link + 1 : link
                const isNearer = !joint || distance < joint.distance
                if (isNearer && this.#isLoop(links.slice(place), end.point)) {
                    joint = { place, distance }
                }
            }
        }
        return { next, joint }
    }

    /**
     * Lists the ends of pieces around a place.
     * @param {Point} place Place.
     * @returns {{ piece: Piece, isReversed: boolean, point: Point, rank: number, distance: number }[]}
     */
    #endsAt({ x, y }) {
        const found = []
        for (let index = this.#firstIndex(x - this.#maxGap); ; index += 1) {
            const end = this.#ends[index]
            if (!end || end.point.x > x + this.#maxGap) return found

            const distance = Math.hypot(end.point.x - x, end.point.y - y)
            if (distance <= this.#maxGap) found.push({ ...end, distance })
        }
    }

    /**
     * Finds the first end that is not left of a place.
     * @param {number} x X coordinate.
     * @returns {number}
     */
    #firstIndex(x) {
        let low = 0
        let high = this.#ends.length
        while (low < high) {
            const middle = (low + high) >> 1
            if (this.#ends[middle].point.x < x) low = middle + 1
            else high = middle
        }
        return low
    }

    /**
     * Tells whether a piece leads back to its own start.
     * @param {Piece} piece Piece.
     * @returns {boolean}
     */
    #isClosed(piece) {
        const { start, end } = piece
        return (
            Math.hypot(end.x - start.x, end.y - start.y) <= this.#maxGap &&
            this.#isLoop([{ piece, isReversed: false }], start)
        )
    }

    /**
     * Tells whether pieces lead away from a place, which those shorter than a
     * gap do not.
     * @param {Link[]} links Pieces that start and end at the place.
     * @param {Point} place Place.
     * @returns {boolean}
     */
    #isLoop(links, place) {
        return links.some(({ piece }) =>
            piece.points.some(
                ({ x, y }) =>
                    Math.hypot(x - place.x, y - place.y) > this.#maxGap
            )
        )
    }

    /**
     * Returns the point where a piece of a chain ends.
     * @param {Link} link Piece of a chain.
     * @returns {Point}
     */
    static #endOf({ piece, isReversed }) {
        return isReversed ? piece.start : piece.end
    }

    /**
     * Turns a chain around.
     * @param {Link[]} links Chain.
     * @returns {Link[]}
     */
    static #turn(links) {
        return links
            .map(({ piece, isReversed }) => ({
                piece,
                isReversed: !isReversed
            }))
            .reverse()
    }
}
