/**
 * Finds the smallest and largest of many numbers. Filled zones of large boards
 * hold more points than one call may take arguments, so `Math.min(...values)`
 * overflows the call stack there.
 */
export class NumberExtent {
    /**
     * Returns the smallest number, like `Math.min` for any count.
     * @param {Iterable<number>} values Numbers.
     * @returns {number} Smallest number, or Infinity without numbers.
     */
    static min(values) {
        let smallest = Infinity
        for (const value of values) smallest = Math.min(smallest, value)
        return smallest
    }

    /**
     * Returns the largest number, like `Math.max` for any count.
     * @param {Iterable<number>} values Numbers.
     * @returns {number} Largest number, or -Infinity without numbers.
     */
    static max(values) {
        let largest = -Infinity
        for (const value of values) largest = Math.max(largest, value)
        return largest
    }
}
