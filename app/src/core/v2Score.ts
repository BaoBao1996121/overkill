import { t } from '../i18n'
import {
  capabilityNames, isStep, latencyMs, selectionKey,
  type Approach, type Capability, type Design, type Priority, type Puzzle, type Selection, type Sequence,
} from '../schema/v2'
import { designError } from '../schema/validateV2'
import { deletions, routeTrack, stepsIn, trace } from './v2Tree'

// Fee is a multiplier relative to one standard model call. Latency is P95 in ms.
export type Costs = Record<Priority, number>
export interface SampleFailure { id: string; label: string; share: number; reasons: string[] }
export interface Verdict { passed: boolean; error?: string; costs: Costs; failures: SampleFailure[] }
export interface Reference { proven: boolean; costs?: Costs }
export interface Score extends Verdict {
  stars: 0 | 1 | 2 | 3
  beatsRecommendation: boolean
  proven: boolean
  deletions: { id: string; label: string; failures: SampleFailure[]; costs: Costs; removable: boolean }[]
}

export function compareCosts(left: Costs, right: Costs, order: readonly Priority[]): number {
  for (const key of order) {
    if (left[key] !== right[key]) return left[key] - right[key]
  }
  return 0
}

export function makeScorer(puzzle: Puzzle, approaches: ReadonlyMap<string, Approach>) {
  const profiles = new Map(puzzle.candidates.map(candidate => {
    const approach = approaches.get(candidate.approachId)!
    return [selectionKey(candidate), {
      category: approach.category,
      name: approach.name,
      capabilities: new Set((Object.keys(approach.capabilities) as Capability[]).filter(key => approach.capabilities[key])),
      services: candidate.services ?? approach.infrastructure.value!,
      feeMilli: candidate.feeMilli ?? Math.round(approach.fee.value! * 1000),
      latency: latencyMs[candidate.latency ?? approach.latency.value!],
      capacityRps: candidate.capacityRps,
    }]
  }))
  const profile = (part: Selection) => profiles.get(selectionKey(part))!

  function evaluate(design: Design): Verdict {
    const mounted = [...stepsIn(design.root), ...(design.runtime ? [design.runtime] : []), ...(design.memory ? [design.memory] : [])]
    const services = new Set(mounted.flatMap(part => profile(part).services))
    const totalLoad = new Map<string, number>()
    let memoryReads = 0
    let memoryWrites = 0
    const results = puzzle.samples.map(sample => {
      const flow = trace(design.root, sample.facts)
      const executed = new Map(flow.executed.map(step => [step.id, profile(step)]))
      const caps = new Set([...executed.values()].flatMap(part => [...part.capabilities]))
      const stepCaps = (id: string, cap: Capability) => executed.get(id)?.capabilities.has(cap)
      const onOrBefore = (a: string, b: string) => a === b || flow.predecessors.get(b)?.has(a)
      const used = new Set<string>()
      const reasons: string[] = []
      let fee = 0
      function run(selection: Selection): number {
        const key = selectionKey(selection)
        const part = profile(selection)
        used.add(key)
        // Accumulate in hundredths of executions/second to preserve exact shares.
        totalLoad.set(key, (totalLoad.get(key) ?? 0) + puzzle.redlines.peakRps * sample.share)
        fee += part.feeMilli
        return part.latency
      }
      const runtimeLatency = design.runtime ? run(design.runtime) : 0
      if (design.runtime) profile(design.runtime).capabilities.forEach(cap => caps.add(cap))

      const memory = design.memory
      if (memory) {
        const readBefore = sample.memory?.readBefore
        const writeAfter = sample.memory?.writeAfter
        const didRead = executed.has(memory.readAt)
        const didWrite = executed.has(memory.writeAt)
        memoryReads += Number(didRead)
        memoryWrites += Number(didWrite)
        if (didRead || didWrite) profile(memory).capabilities.forEach(cap => caps.add(cap))
        if (readBefore && (!didRead || !flow.executed.some(step =>
          stepCaps(step.id, readBefore) && onOrBefore(memory.readAt, step.id)))) {
          reasons.push(t(`要在「${capabilityNames[readBefore]}」之前读取记忆。`,
            `Read memory before the step that will ${capabilityNames[readBefore]}.`))
        }
        if (writeAfter && (!didWrite || !flow.executed.some(step =>
          stepCaps(step.id, writeAfter) && onOrBefore(step.id, memory.writeAt)))) {
          reasons.push(t(`要在「${capabilityNames[writeAfter]}」之后写入记忆。`,
            `Write memory after the step that will ${capabilityNames[writeAfter]}.`))
        }
      } else if (sample.memory) reasons.push(t('缺少需要的记忆读写。', "Add memory and bind its read and write steps."))

      for (const cap of sample.requires) if (!caps.has(cap)) reasons.push(t(`还需要「${capabilityNames[cap]}」的步骤。`, `Add a step to ${capabilityNames[cap]}.`))
      for (const cap of sample.forbids ?? []) if (caps.has(cap)) reasons.push(t(`这类输入不能走「${capabilityNames[cap]}」这一步。`, `This input must skip any step that would ${capabilityNames[cap]}.`))
      for (const [first, then] of sample.before ?? []) {
        const consumers = flow.executed.filter(step => stepCaps(step.id, then))
        if (consumers.some(step => ![...flow.predecessors.get(step.id)!].some(id => stepCaps(id, first)))) {
          reasons.push(t(`先「${capabilityNames[first]}」，再「${capabilityNames[then]}」。`,
            `First ${capabilityNames[first]}, then ${capabilityNames[then]}.`))
        }
      }

      function latency(track: Sequence): number {
        return track.items.reduce((sum, item) => {
          if (isStep(item)) {
            let duration = run(item)
            if (memory?.readAt === item.id) duration += run(memory)
            if (memory?.writeAt === item.id) duration += run(memory)
            return sum + duration
          }
          return sum + (item.kind === 'all' ? Math.max(...item.lanes.map(latency)) : latency(routeTrack(item, sample.facts)))
        }, 0)
      }
      const duration = runtimeLatency + latency(design.root)
      if (fee > puzzle.redlines.budgetMilli) reasons.push(t(`单次费用 ${fee / 1000} 倍，超过预算 ${puzzle.redlines.budgetMilli / 1000} 倍。`,
        `This request costs ${fee / 1000}×, above the ${puzzle.redlines.budgetMilli / 1000}× budget.`))
      return { sample, reasons, used, fee, duration }
    })
    let share = 0
    const p95 = [...results].sort((a, b) => a.duration - b.duration)
      .find(result => (share += result.sample.share) >= 95)!.duration
    const overloaded = new Set([...totalLoad].filter(([key, rps]) => rps > profiles.get(key)!.capacityRps * 100)
      .map(([key]) => key))
    const failures = results.flatMap(({ sample, reasons, used, duration }) => {
      if (design.memory && (!memoryReads || !memoryWrites)) {
        reasons.push(t('记忆的读、写步骤必须各有至少一个样例能执行。', "At least one test case must reach each memory binding."))
      }
      if (p95 > puzzle.redlines.p95Ms && duration > puzzle.redlines.p95Ms) {
        reasons.push(t(`这类请求用时 ${duration} ms，整体 P95 为 ${p95} ms，超过 ${puzzle.redlines.p95Ms} ms。`,
          `This request takes ${duration} ms. Overall P95 is ${p95} ms, above the ${puzzle.redlines.p95Ms} ms limit.`))
      }
      for (const key of used) if (overloaded.has(key)) {
        reasons.push(t(`「${profiles.get(key)!.name}」要处理 ${totalLoad.get(key)! / 100} 次/秒，超过容量。`,
          `${profiles.get(key)!.name} needs ${totalLoad.get(key)! / 100} req/s, above its capacity.`))
      }
      return reasons.length ? [{ id: sample.id, label: sample.label, share: sample.share, reasons }] : []
    })
    function blocks(track: Sequence): number {
      return track.items.reduce((sum, item) => sum + 1 + (isStep(item) ? 0
        : item.kind === 'all' ? item.lanes.reduce((total, lane) => total + blocks(lane), 0)
          : blocks(item.fallback) + item.cases.reduce((total, arm) => total + blocks(arm.track), 0)), 0)
    }
    return {
      passed: failures.length === 0, failures,
      costs: {
        infrastructure: services.size,
        fee: results.reduce((sum, result) => sum + result.fee * result.sample.share, 0) / 100_000,
        latency: p95,
        blocks: blocks(design.root) + Number(Boolean(design.runtime)) + Number(Boolean(design.memory)),
      },
    }
  }

  function score(design: unknown, reference?: Reference): Score {
    const error = designError(design, puzzle, approaches)
    const invalidCosts: Costs = { infrastructure: 0, fee: 0, latency: 0, blocks: 0 }
    if (error) return { passed: false, error, costs: invalidCosts, failures: [], stars: 0,
      beatsRecommendation: false, proven: Boolean(reference?.proven), deletions: [] }
    const valid = design as Design
    const result = evaluate(valid)
    const gap = reference?.costs ? compareCosts(result.costs, reference.costs, puzzle.priorities) : undefined
    const beatsRecommendation = result.passed && gap !== undefined && gap < 0
    const changes = deletions(valid).map(change => {
      const verdict = evaluate(change.design)
      return {
        id: change.id, label: approaches.get(change.label)?.name ?? change.label, failures: verdict.failures, costs: verdict.costs,
        removable: verdict.passed && compareCosts(verdict.costs, result.costs, puzzle.priorities) < 0,
      }
    })
    return {
      ...result, beatsRecommendation,
      stars: !result.passed ? 0 : gap !== undefined && gap <= 0 ? 3 : changes.some(change => change.removable) ? 1 : 2,
      proven: Boolean(reference?.proven) && !beatsRecommendation, deletions: changes,
    }
  }
  return { profile, evaluate, score }
}
