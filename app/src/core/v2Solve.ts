import { capabilities, isStep, selectionKey, type Approach, type Capability, type Design, type Puzzle, type Selection, type Sequence } from '../schema/v2'
import { designError } from '../schema/validateV2'
import { compareCosts, makeScorer, type Costs } from './v2Score'
import { fill, mapTrack, sequence, shapeSpace } from './v2Space'
import { deletions, designKey, stepsIn, trace } from './v2Tree'

export interface RankedDesign { design: Design; costs: Costs }
export interface SearchResult {
  v: 2
  puzzleId: string
  exhausted: boolean
  proven: boolean
  costs?: Costs
  best: RankedDesign[]
  nearMisses: RankedDesign[]
  stats: {
    shapes: number
    combinations: number
    states: number
    screened: number
    bounded: number
    evaluated: number
    neighbors: number
    elapsedMs: number
  }
}

const bit = (cap: Capability) => 1 << capabilities.indexOf(cap)
const mask = (caps: Iterable<Capability>) => [...caps].reduce((bits, cap) => bits | bit(cap), 0)
const covers = (offered: number, needed: number) => (offered & needed) === needed

export function solvePuzzle(puzzle: Puzzle, approaches: ReadonlyMap<string, Approach>, maxStates = Infinity): SearchResult {
  const start = performance.now()
  const scorer = makeScorer(puzzle, approaches)
  const entries = puzzle.candidates.map(({ approachId, projectId }) => {
    const choice = projectId === undefined ? { approachId } : { approachId, projectId }
    const profile = scorer.profile(choice)
    return { choice, ...profile, bits: mask(profile.capabilities) }
  })
  const options = entries.filter(entry => entry.category !== 'runtime' && entry.category !== 'memory')
  const runtimes = [undefined, ...entries.filter(entry => entry.category === 'runtime')]
  const memories = [undefined, ...entries.filter(entry => entry.category === 'memory')]
  const queries = puzzle.samples.map(sample => ({ need: mask(sample.requires), forbid: mask(sample.forbids ?? []), sample }))
  const stepBits = options.reduce((bits, option) => bits | option.bits, 0)
  const memoryTraffic = queries.reduce((total, { sample }) => total + sample.share
    * (Number(Boolean(sample.memory?.readBefore)) + Number(Boolean(sample.memory?.writeAfter))), 0)
  const foundations = runtimes.flatMap(runtime => memories.flatMap(memory => {
    const runtimeBits = runtime?.bits ?? 0
    const bits = runtimeBits | (memory?.bits ?? 0)
    if ((!memory && memoryTraffic > 0) || queries.some(({ need, forbid }) =>
      !covers(stepBits | bits, need) || Boolean(runtimeBits & forbid))) return []
    return [{
      runtime: runtime?.choice, memory: memory?.choice, bits,
      services: [...new Set([...(runtime?.services ?? []), ...(memory?.services ?? [])])],
      fee: (runtime?.feeMilli ?? 0) * 100 + (memory?.feeMilli ?? 0) * memoryTraffic,
      latency: runtime?.latency ?? 0,
      blocks: Number(Boolean(runtime)) + Number(Boolean(memory)),
    }]
  }))
  const baseBits = foundations.reduce((all, base) => all | base.bits, 0)
  const best = new Map<string, RankedDesign>()
  let bestCost: Costs | undefined
  let interrupted = false
  const stats: SearchResult['stats'] = {
    shapes: 0, combinations: 0, states: 0, screened: 0, bounded: 0, evaluated: 0, neighbors: 0, elapsedMs: 0,
  }
  const stepLimit = puzzle.limits.steps
  const designCount = (steps: number) => options.length ** steps * runtimes.length * (1 + (memories.length - 1) * steps ** 2)
  const useBounds = designCount(stepLimit) > 5_000

  for (const blueprint of shapeSpace(puzzle)) {
    const steps = stepsIn(blueprint)
    stats.shapes++
    stats.combinations += designCount(steps.length)
    const traces = queries.map(({ sample }) => trace(blueprint, sample.facts))
    const paths = traces.map(flow => flow.predecessors)
    const visits = steps.map(step => queries.flatMap((_, index) => paths[index].has(step.id) ? [index] : []))
    const groupCount = countGroups(blueprint)
    const orderChecks = steps.map(step => queries.flatMap(({ sample }, index) => {
      const preceding = paths[index].get(step.id)
      return preceding ? (sample.before ?? []).map(([first, then]) => ({
        first: bit(first), then: bit(then), predecessors: [...preceding].map(id => Number(id.slice(1))),
      })) : []
    }))
    const available: number[] = []
    const choices = steps.map((_, index) => {
      const forbidden = visits[index].reduce((bits, sample) => bits | queries[sample].forbid, 0)
      const share = visits[index].reduce((sum, sample) => sum + queries[sample].sample.share, 0)
      const viable = options.filter(part => !(part.bits & forbidden) && share * puzzle.redlines.peakRps <= part.capacityRps * 100
        && orderChecks[index].every(rule => !(part.bits & rule.then)
          || rule.predecessors.some(prior => available[prior] & rule.first)))
      available.push(viable.reduce((bits, part) => bits | part.bits, 0))
      return viable
    })
    const remainingFee = Array<number>(steps.length + 1).fill(0)
    const remainingCoverage = Array.from({ length: steps.length + 1 }, () => queries.map(() => 0))
    for (let index = steps.length - 1; index >= 0; index--) {
      const possible = choices[index].reduce((bits, option) => bits | option.bits, 0)
      const share = visits[index].reduce((sum, sample) => sum + queries[sample].sample.share, 0)
      remainingFee[index] = remainingFee[index + 1] + (choices[index].length
        ? Math.min(...choices[index].map(item => item.feeMilli)) * share : Infinity)
      remainingCoverage[index] = queries.map((_, sample) =>
        remainingCoverage[index + 1][sample] | (visits[index].includes(sample) ? possible : 0))
    }
    const assigned: Selection[] = []
    const assignedBits: number[] = []
    const bindings = steps.flatMap(write => steps.map(read => ({ writeAt: write.id, readAt: read.id })))
    function search(position: number, offered: number[], services: ReadonlySet<string>, fee: number) {
      if (interrupted) return
      if (stats.states >= maxStates) {
        interrupted = true
        return
      }
      stats.states++
      if (!Number.isFinite(remainingFee[position])
        || queries.some(({ need }, index) => !covers(offered[index] | remainingCoverage[position][index] | baseBits, need))) {
        stats.screened++
        return
      }
      const viableBases = foundations.filter(base => (!base.memory || steps.length)
        && queries.every(({ need }, index) => covers(offered[index] | remainingCoverage[position][index] | base.bits, need)))
      if (!viableBases.length) {
        stats.screened++
        return
      }
      // All terms are monotone lower bounds, including mandatory foundation
      // services and memory accesses. Strict comparison preserves ties.
      if (useBounds && bestCost && viableBases.every(base => compareCosts({
        infrastructure: new Set([...services, ...base.services]).size,
        fee: (fee + remainingFee[position] + base.fee) / 100_000,
        latency: base.latency, blocks: steps.length + groupCount + base.blocks,
      }, bestCost!, puzzle.priorities) > 0)) {
        stats.bounded++
        return
      }
      if (position === steps.length) {
        const root = fill(blueprint, assigned)
        for (const base of viableBases) {
          for (const binding of base.memory ? bindings : [undefined]) {
            const memory = base.memory && binding ? { ...base.memory, ...binding } : undefined
            if (queries.some(({ sample }, index) =>
              Boolean(sample.memory?.readBefore && (!memory || !paths[index].has(memory.readAt)))
              || Boolean(sample.memory?.writeAfter && (!memory || !paths[index].has(memory.writeAt))))) {
              stats.screened++
              continue
            }
            if (stats.states >= maxStates) {
              interrupted = true
              return
            }
            stats.states++
            const design: Design = { v: 2, root, runtime: base.runtime, memory }
            const verdict = scorer.evaluate(design)
            stats.evaluated++
            if (!verdict.passed) continue
            const order = bestCost ? compareCosts(verdict.costs, bestCost, puzzle.priorities) : -1
            if (order > 0) continue
            if (order < 0) best.clear()
            bestCost = verdict.costs
            best.set(designKey(design), { design, costs: verdict.costs })
          }
        }
        return
      }
      const active = visits[position]
      const share = active.reduce((sum, sample) => sum + queries[sample].sample.share, 0)
      for (const part of choices[position]) {
        if (orderChecks[position].some(rule => (part.bits & rule.then)
          && !rule.predecessors.some(prior => assignedBits[prior] & rule.first))) {
          stats.screened++
          continue
        }
        assigned[position] = part.choice
        assignedBits[position] = part.bits
        const coverage = offered.map((bits, index) => active.includes(index) ? bits | part.bits : bits)
        search(position + 1, coverage, new Set([...services, ...part.services]), fee + share * part.feeMilli)
      }
    }
    search(0, queries.map(() => 0), new Set(), 0)
    if (interrupted) break
  }
  const neighbors = new Map<string, RankedDesign>()
  const visited = new Set(best.keys())
  if (!interrupted && bestCost) for (const { design } of best.values()) {
    for (const neighbor of oneEdit(design, options.map(item => item.choice), runtimes.map(item => item?.choice),
      memories.flatMap(item => item ? [item.choice] : []), puzzle.limits.steps)) {
      const key = designKey(neighbor)
      if (visited.has(key) || designError(neighbor, puzzle, approaches)) continue
      visited.add(key)
      const verdict = scorer.evaluate(neighbor)
      stats.neighbors++
      if (!verdict.passed) continue
      if (compareCosts(verdict.costs, bestCost, puzzle.priorities) <= 0) {
        throw new Error(`${puzzle.id} 的单步邻居与已搜索的最优解不一致。`)
      }
      neighbors.set(key, { design: neighbor, costs: verdict.costs })
    }
  }
  stats.elapsedMs = performance.now() - start
  return {
    v: 2, puzzleId: puzzle.id, exhausted: !interrupted, proven: !interrupted && best.size > 0, costs: bestCost,
    best: [...best.values()],
    nearMisses: [...neighbors.values()].sort((left, right) => compareCosts(left.costs, right.costs, puzzle.priorities)),
    stats,
  }
}

function countGroups(track: Sequence): number {
  return track.items.reduce((sum, item) => sum + (isStep(item) ? 0 : 1 + (item.kind === 'all'
    ? item.lanes.reduce((total, lane) => total + countGroups(lane), 0)
    : countGroups(item.fallback) + item.cases.reduce((total, arm) => total + countGroups(arm.track), 0))), 0)
}

// A one-edit alternative changes a single foundation or adds, removes, or
// replaces a step on a track. Empty groups collapse after deletion.
function* oneEdit(design: Design, options: Selection[], runtimes: (Selection | undefined)[],
  memories: Selection[], maxSteps: number): Generator<Design> {
  const steps = stepsIn(design.root)
  const stepIds = new Set(steps.map(step => step.id))
  for (const runtime of runtimes) yield { ...design, runtime }
  yield { ...design, memory: undefined }
  for (const memory of memories) for (const write of steps) for (const read of steps) {
    yield { ...design, memory: { ...memory, writeAt: write.id, readAt: read.id } }
  }
  for (const change of deletions(design)) {
    if (stepIds.has(change.id) && change.design.memory === design.memory) yield change.design
  }
  for (const step of steps) for (const choice of options) {
    if (selectionKey(step) !== selectionKey(choice)) {
      yield { ...design, root: mapTrack(design.root, item => item.id === step.id ? { id: step.id, ...choice } : item) }
    }
  }
  if (steps.length < maxSteps) {
    for (const choice of options) for (const root of insertions(design.root, { id: 'added', ...choice })) {
      yield { ...design, root }
    }
  }
}

function* insertions(track: Sequence, step: Sequence['items'][number]): Generator<Sequence> {
  const items = track.items
  for (let index = 0; index <= items.length; index++) yield sequence([...items.slice(0, index), step, ...items.slice(index)])
  const replace = (index: number, item: Sequence['items'][number]) =>
    sequence(items.map((current, position) => position === index ? item : current))
  for (const [index, item] of items.entries()) {
    if (isStep(item)) continue
    if (item.kind === 'all') {
      for (const [arm, lane] of item.lanes.entries()) for (const child of insertions(lane, step)) {
        yield replace(index, { ...item, lanes: item.lanes.map((current, position) => position === arm ? child : current) })
      }
    } else {
      for (const fallback of insertions(item.fallback, step)) yield replace(index, { ...item, fallback })
      for (const [arm, clause] of item.cases.entries()) for (const child of insertions(clause.track, step)) {
        yield replace(index, { ...item, cases: item.cases.map((current, position) =>
          position === arm ? { ...current, track: child } : current) })
      }
    }
  }
}
