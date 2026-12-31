/** Too few or too soon tell nothing of how long the rest takes. */
const LEAST_DONE = 5
const LEAST_MS = 10 * 1000
/** Where the last ones went this many times faster or slower than all, nobody can tell. */
const JUMPY = 2.5
/** What was done before is told of all at once, faster than any page goes. */
const AT_ONCE_MS = 20

/** Tells how long the rest of so many alike tasks takes: rather too long than too short, and null where it cannot be told or nothing is left. */
export function createPace(now: () => number = () => performance.now()) {
  let marks: { done: number, at: number }[] = []
  return {
    reset() { marks = [] },
    tell(done: number) {
      const [last, at] = [marks.at(-1), now()]
      if (last?.done === done) { return }
      const isAnew = !!last && (done < last.done || (marks.length === 1 && at - last.at < AT_ONCE_MS))
      if (isAnew) { marks = [] }
      marks.push({ done, at })
    },
    left(total: number): number | null {
      const [first, last] = [marks[0], marks.at(-1)]
      if (!first || !last || last.done >= total || last.done - first.done < LEAST_DONE || now() - first.at < LEAST_MS) { return null }
      const recent = marks.findLast(({ done }) => last.done - done >= LEAST_DONE) ?? first
      const whole = (last.at - first.at) / (last.done - first.done)
      // To this moment, so that one that takes long counts before it is done.
      const late = (now() - recent.at) / (last.done - recent.done)
      if (Math.max(whole, late) > JUMPY * Math.min(whole, late)) { return null }
      return Math.max(whole, late) * (total - last.done)
    },
  }
}
