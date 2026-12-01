import {
  slotNames, type ArchitectureGraph, type ComponentEntry, type OntologyPack, type Placement, type Policy, type ScoreResult,
} from '../schema'
import { deriveGraph, entryId } from './deriveGraph'

type Verdict = Omit<ScoreResult['checks'][number], 'id'>

interface Step {
  id: string
  parents: number[]
  opaque: boolean
  certain: Set<string>
  possible: Set<string>
}

function checkBefore(steps: Step[], first: string, then: string): Verdict {
  // Carry existence of a bypass through each merge without enumerating paths.
  const unproven = new Uint8Array(steps.length)
  const bypass = new Uint8Array(steps.length)
  let proven = false
  let unknown = false
  for (const [index, step] of steps.entries()) {
    const lacksProof = step.id === entryId || step.parents.some(parent => unproven[parent] === 1)
    const lacksFirst = step.id === entryId || step.parents.some(parent => bypass[parent] === 1)
    const possibleFirst = step.possible.has(first) || step.certain.has(first)
    const explicitFirst = !step.opaque && step.certain.has(first)
    if (step.certain.has(then)) {
      if (lacksFirst && !possibleFirst) {
        return { state: 'conflict', reason: '存在绕过前置步骤而到达目标的路径。' }
      }
      if (lacksProof) unknown = true
      else proven = true
    } else if (step.possible.has(then)) {
      unknown = true
    }
    unproven[index] = Number(lacksProof && !explicitFirst)
    bypass[index] = Number(lacksFirst && !possibleFirst)
  }
  if (unknown) return { state: 'unknown', reason: '部分路径的执行顺序或组件能力待核。' }
  if (proven) return { state: 'satisfied', reason: '每条到达目标的路径都先经过要求的步骤。' }
  return { state: 'missing', reason: '还缺少可到达的目标步骤。' }
}

export function evaluate(
  ontology: OntologyPack,
  graph: ArchitectureGraph,
  catalog: readonly ComponentEntry[],
  policy: Policy,
): ScoreResult {
  const byId = new Map(catalog.map(component => [component.id, component]))
  const { nodes, edges } = deriveGraph(graph)
  const incoming = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.kind !== 'flow') continue
    const parents = incoming.get(edge.to)
    if (parents) parents.push(edge.from)
    else incoming.set(edge.to, [edge.from])
  }

  const steps: Step[] = []
  const reachable = new Map<string, number>()
  const placed = new Set<string>()
  const certain = new Set<string>()
  const possible = new Set<string>()
  let blocks = 0
  let components = 0
  let total = 0
  for (const node of nodes) {
    if (node.kind === 'delegate') continue
    const attached: [string, Placement][] = node.kind === 'op' ? [[node.component, 'op']]
      : node.kind === 'agent' ? slotNames.flatMap(slot => node.slots[slot].map(id => [id, slot] as [string, Placement])) : []
    if (node.kind === 'op' || node.kind === 'agent' || node.kind === 'branch' || node.kind === 'parallel') {
      blocks++
      components += attached.length
      total += node.kind === 'agent' ? 1 + attached.length : 1
      for (const [id] of attached) placed.add(id)
    }

    const inputs = incoming.get(node.id) ?? []
    const parents: number[] = []
    for (const id of inputs) {
      const parent = reachable.get(id)
      if (parent !== undefined) parents.push(parent)
    }
    if (node.kind !== 'entry' && parents.length === 0) continue
    if (node.kind === 'join' && node.mode === 'all' && parents.length !== node.arms) continue
    reachable.set(node.id, steps.length)
    const step: Step = { id: node.id, parents, opaque: node.kind === 'agent', certain: new Set(), possible: new Set() }
    for (const [id, placement] of attached) {
      const component = byId.get(id)
      if (!component?.placements.includes(placement)) continue
      for (const capability of component.capabilities) {
        if (component.evidence.verified) {
          step.certain.add(capability)
          certain.add(capability)
        } else {
          step.possible.add(capability)
          possible.add(capability)
        }
      }
    }
    steps.push(step)
  }

  let satisfied = 0
  let unverified = 0
  let evidenced = 0
  let weight = 0
  let hardConflict = false
  let hardPass = true
  const checks = ontology.constraints.map(({ id, rule, hard, weight: itemWeight }) => {
    let verdict: Verdict
    switch (rule.kind) {
      case 'has':
        if (certain.has(rule.capability)) verdict = { state: 'satisfied', reason: '有可到达的已核实组件。' }
        else if (possible.has(rule.capability)) verdict = { state: 'unknown', reason: '组件能力证据待核。' }
        else verdict = { state: 'missing', reason: '还缺少可到达的组件。' }
        break
      case 'before':
        verdict = checkBefore(steps, rule.first, rule.then)
        break
      case 'forbidTogether':
        verdict = rule.components.every(component => placed.has(component))
          ? { state: 'conflict', reason: '放入了互斥组件。' }
          : { state: 'satisfied', reason: '图中没有同时放入互斥组件。' }
        break
    }
    weight += itemWeight
    if (verdict.state === 'satisfied') satisfied += itemWeight
    if (verdict.state === 'unknown') unverified += itemWeight
    if (verdict.state === 'satisfied' || verdict.state === 'conflict') evidenced += itemWeight
    if (hard && verdict.state !== 'satisfied') hardPass = false
    if (hard && verdict.state === 'conflict') hardConflict = true
    return { id, ...verdict }
  })
  const percentage = (amount: number) => weight === 0 ? 0 : Math.min(100, (amount / weight) * 100)
  const match: ScoreResult['match'] = [percentage(satisfied), percentage(satisfied + unverified)]
  const overBudget = policy.complexityCap !== undefined && total > policy.complexityCap
  return {
    v: 1, caseId: ontology.id, graphId: graph.id, policyId: policy.id, checks, match,
    confidence: percentage(evidenced), complexity: { blocks, components, total },
    total: hardConflict || overBudget ? 0 : match[0], hardConflict, overBudget,
    passed: hardPass && !overBudget,
  }
}

export function compareScores(left: ScoreResult, right: ScoreResult): number {
  return right.total - left.total
    || left.complexity.components - right.complexity.components
    || left.complexity.total - right.complexity.total
}
