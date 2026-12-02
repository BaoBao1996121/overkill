import { isStep, type Item, type Puzzle, type Selection, type Sequence } from '../schema/v2'

export const sequence = (items: Item[] = []): Sequence => ({ kind: 'seq', items })

export function mapTrack(track: Sequence, map: (item: Item) => Item): Sequence {
  return sequence(track.items.map(item => map(isStep(item) ? item : item.kind === 'all'
    ? { ...item, lanes: item.lanes.map(lane => mapTrack(lane, map)) }
    : { ...item, cases: item.cases.map(arm => ({ ...arm, track: mapTrack(arm.track, map) })),
      fallback: mapTrack(item.fallback, map) })))
}

export function fill(blueprint: Sequence, selections: readonly Selection[]): Sequence {
  return mapTrack(blueprint, item => isStep(item) ? { id: item.id, ...selections[Number(item.id.slice(1))] } : item)
}

function* sizes(total: number, lanes: number, emptyLast = false): Generator<number[]> {
  if (lanes === 1) {
    if (total > 0 || emptyLast) yield [total]
    return
  }
  for (let first = 1; first < total + 1; first++) {
    for (const rest of sizes(total - first, lanes - 1, emptyLast)) yield [first, ...rest]
  }
}

function* combinations<T>(options: readonly (() => Iterable<T>)[], index = 0): Generator<T[]> {
  if (index === options.length) {
    yield []
    return
  }
  for (const option of options[index]()) {
    for (const rest of combinations(options, index + 1)) yield [option, ...rest]
  }
}

function routeConditions(values: readonly string[], arms: number): string[][][] {
  const result: string[][][] = []
  const limit = 1 << values.length
  function choose(previous: number, used: number, conditions: string[][]) {
    if (conditions.length === arms) {
      result.push(conditions)
      return
    }
    for (let mask = previous + 1; mask < limit; mask++) {
      if (!(mask & used)) choose(mask, used | mask, [...conditions, values.filter((_, index) => mask & (1 << index))])
    }
  }
  choose(0, 0, [])
  return result
}

// Split each sequence into its first item and suffix. For containers distribute
// the steps across the lanes, then recurse with one less nesting level.
// Ordering predicates and parallel lanes once removes presentation duplicates.
export function* shapeSpace(puzzle: Puzzle): Generator<Sequence> {
  const conditions = Object.entries(puzzle.routeFields).map(([field, values]) => [
    field, Array.from({ length: puzzle.limits.lanes - 1 }, (_, index) => routeConditions(values, index + 1)),
  ] as const)
  const allSamples = (1 << puzzle.samples.length) - 1
  function* tracks(total: number, depth: number, active: number): Generator<Sequence> {
    if (total === 0) yield sequence()
    for (let first = 1; first <= total; first++) {
      for (const item of items(first, depth, active)) {
        for (const rest of tracks(total - first, depth, active)) yield sequence([item, ...rest.items])
      }
    }
  }
  function* items(total: number, depth: number, active: number): Generator<Item> {
    if (total === 1) yield { id: '', approachId: '' }
    if (depth === 0) return
    for (let count = 2; count <= puzzle.limits.lanes; count++) {
      for (const partition of sizes(total, count)) {
        for (const lanes of combinations(partition.map(size => () => tracks(size, depth - 1, active)))) {
          const signatures = lanes.map(lane => JSON.stringify(lane))
          if (signatures.every((key, index) => index === 0 || signatures[index - 1] <= key)) {
            yield { kind: 'all', id: '', lanes, join: 'all' }
          }
        }
      }
      for (const [field, splits] of conditions) {
        if (!splits[count - 2].length) continue
        for (const clauses of splits[count - 2]) {
          const matched = clauses.map(values => puzzle.samples.reduce((mask, sample, index) =>
            values.includes(sample.facts[field]) ? mask | (1 << index) : mask, 0) & active)
          const fallback = active & ~matched.reduce((all, bits) => all | bits, 0)
          // Unreachable arms add blocks with no behavior. A single reachable
          // lane can replace its route. Neither case can tie for optimum.
          // Memory bindings into unreachable arms already fail grading.
          if (matched.some(bits => !bits) || (count === 2 && !fallback)) continue
          const reach = [...matched, fallback]
          for (const partition of sizes(total, count, true)) {
            if (!fallback && partition[count - 1] > 0) continue
            for (const lanes of combinations(partition.map((size, index) => () => tracks(size, depth - 1, reach[index])))) {
              yield { kind: 'route', id: '', field, cases: clauses.map((values, index) => ({ values, track: lanes[index] })),
                fallback: lanes[count - 1] }
            }
          }
        }
      }
    }
  }
  for (let size = 0; size <= puzzle.limits.steps; size++) {
    for (const track of tracks(size, puzzle.limits.depth, allSamples)) {
      let step = 0
      let group = 0
      yield mapTrack(track, item => ({ ...item, id: isStep(item) ? `s${step++}` : `g${group++}` }))
    }
  }
}
