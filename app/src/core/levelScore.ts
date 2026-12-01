import type { ArchitectureGraph, ComponentEntry, OntologyPack, Policy, ScoreResult, SlotName, Source, Track } from '../schema'
import { deriveGraph, entryId, exitId, joinId, type GraphNode } from './deriveGraph'
import { evaluate } from './evaluate'

export type LayoutRule =
  | { kind: 'parallel'; arms: [string, string]; then: string }
  | { kind: 'delegation'; roles: [string, string]; then: string }
  | { kind: 'attachment'; slots: SlotName[]; capability: string; then: string }

export interface LayoutRequirement {
  id: string
  label: string
  weight: number
  rule: LayoutRule
  source: Source
}

function flow(graph: ArchitectureGraph, proves: (node: GraphNode) => boolean) {
  const { nodes, edges } = deriveGraph(graph)
  const inputs = new Map<string, string[]>()
  for (const edge of edges) {
    if (edge.kind !== 'flow') continue
    const parents = inputs.get(edge.to) ?? []
    parents.push(edge.from)
    inputs.set(edge.to, parents)
  }
  const after = new Map<string, boolean>()
  return nodes.flatMap(node => {
    const parents = (inputs.get(node.id) ?? []).filter(id => after.has(id))
    const all = node.kind === 'join' && node.mode === 'all'
    if (node.id !== entryId && (!parents.length || all && parents.length !== node.arms)) return []
    const before = parents.length > 0 && (all ? parents.some(id => after.get(id)) : parents.every(id => after.get(id)))
    after.set(node.id, before || proves(node))
    return [{ node, before }]
  })
}

export function evaluateLevel(
  ontology: OntologyPack, graph: ArchitectureGraph, catalog: readonly ComponentEntry[], policy: Policy,
  layout: readonly LayoutRequirement[] = [],
): ScoreResult {
  const base = evaluate(ontology, graph, catalog, policy)
  if (!layout.length) return base
  const verified = new Map(catalog.filter(item => item.evidence.verified).map(item => [item.id, item]))
  const provides = (id: string, placement: 'op' | SlotName, capability: string) => {
    const item = verified.get(id)
    return item?.placements.includes(placement) && item.capabilities.includes(capability)
  }
  const has = (node: GraphNode, capability: string) => node.kind === 'op' && provides(node.component, 'op', capability)
    || node.kind === 'agent' && Object.entries(node.slots).some(([slot, entries]) =>
      entries.some(id => provides(id, slot as SlotName, capability)))
  const qualifyingJoins = (track: Track, arms: [string, string]) => {
    const joins = new Set<string>()
    const armHas = (lane: Track, capability: string) => flow({ v: 1, id: 'arm', track: lane },
      node => node.kind === 'op' && Boolean(provides(node.component, 'op', capability)))
      .some(({ node, before }) => node.id === exitId && before)
    function visit(lane: Track) {
      for (const block of lane) {
        if (block.kind === 'parallel') {
          const [left, right] = block.arms
          const [first, second] = arms
          if (armHas(left, first) && armHas(right, second) || armHas(left, second) && armHas(right, first)) {
            joins.add(joinId(block.id))
          }
          block.arms.forEach(visit)
        } else if (block.kind === 'branch') {
          block.arms.forEach(arm => visit(arm.track))
        }
      }
    }
    visit(track)
    return joins
  }
  const checks = layout.map(({ id, rule }): ScoreResult['checks'][number] => {
    const joins = rule.kind === 'parallel' ? qualifyingJoins(graph.track, rule.arms) : undefined
    const targets = flow(graph, node => {
      if (rule.kind === 'parallel') return joins!.has(node.id)
      if (rule.kind === 'attachment') return node.kind === 'op' && Boolean(provides(node.component, 'op', rule.capability))
      if (node.kind !== 'agent' || !node.slots.runtime.some(id => verified.get(id)?.placements.includes('runtime'))) return false
      const [first, second] = rule.roles
      return node.slots.delegate.some(id => provides(id, 'delegate', first)
        && node.slots.delegate.some(other => other !== id && provides(other, 'delegate', second)))
    }).filter(({ node }) => has(node, rule.then))
    if (!targets.length) return { id, state: 'missing', reason: '还缺少可到达的后续步骤。' }
    if (targets.some(({ node, before }) => !before && !(rule.kind === 'attachment' && node.kind === 'agent'
      && rule.slots.some(slot => node.slots[slot].some(id => provides(id, slot, rule.capability)))))) {
      const reason = {
        parallel: '有汇总路径绕过了两路检索等齐汇合。',
        delegation: '有汇总路径没有经过具备两项独立职责的委派。',
        attachment: '有答复路径无法取得本次答复需要的长期记忆。',
      }
      return { id, state: 'conflict', reason: reason[rule.kind] }
    }
    return { id, state: 'satisfied', reason: '每条路径都具备要求的结构。' }
  })
  const baseWeight = ontology.constraints.reduce((sum, item) => sum + item.weight, 0)
  const totalWeight = baseWeight + layout.reduce((sum, item) => sum + item.weight, 0)
  const satisfied = layout.reduce((sum, item, index) => sum + (checks[index].state === 'satisfied' ? item.weight : 0), 0)
  const evidenced = layout.reduce((sum, item, index) => sum + (checks[index].state === 'missing' ? 0 : item.weight), 0)
  const combined = (amount: number, extra: number) => Math.min(100, (amount * baseWeight + extra * 100) / totalWeight)
  const match: ScoreResult['match'] = [combined(base.match[0], satisfied), combined(base.match[1], satisfied)]
  const hardConflict = base.hardConflict || checks.some(check => check.state === 'conflict')
  return {
    ...base, checks: [...base.checks, ...checks], match, confidence: combined(base.confidence, evidenced),
    hardConflict, total: hardConflict || base.overBudget ? 0 : match[0],
    passed: base.passed && checks.every(check => check.state === 'satisfied'),
  }
}
