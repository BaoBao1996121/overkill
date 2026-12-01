import { slotNames, type AgentSlots, type ArchitectureGraph, type Block, type ComponentEntry, type Placement, type Track } from '../schema'

export type Plan = PlanBlock[]
type PlanBlock = string
  | { agent: Partial<AgentSlots> }
  | { parallel: [Plan, Plan] }
  | { branch: [{ when: string; track: Plan }, { when: string; track: Plan }]; merge: boolean }

export function emptySlots(): AgentSlots {
  return { runtime: [], tools: [], memory: [], guardrails: [], delegate: [] }
}

export function planChoices(catalog: readonly ComponentEntry[], requirement: string, placement: Placement) {
  return catalog.filter(item => item.placements.includes(placement)
    && (item.id === requirement || item.evidence.verified && item.capabilities.includes(requirement)))
}

function product<T>(choices: T[][]): T[][] {
  return choices.reduce<T[][]>((prefixes, values) => prefixes.flatMap(prefix => values.map(value => [...prefix, value])), [[]])
}

export function expandPlan(plan: Plan, catalog: readonly ComponentEntry[]): ArchitectureGraph[] {
  let nextId = 1
  const expand = (items: Plan): Track[] => product(items.map((item): Block[] => {
    const id = `plan-${nextId++}`
    if (typeof item === 'string') return planChoices(catalog, item, 'op')
      .map(component => ({ kind: 'op', id, component: component.id }))
    if ('agent' in item) {
      const parts = slotNames.flatMap(slot => (item.agent[slot] ?? []).map(need =>
        planChoices(catalog, need, slot).map(component => ({ slot, id: component.id }))))
      return product(parts).flatMap(parts => {
        const slots = emptySlots()
        for (const part of parts) slots[part.slot].push(part.id)
        if (slots.runtime.length > 1 || slots.memory.length > 1
          || slotNames.some(slot => slots[slot].length !== new Set(slots[slot]).size)) return []
        return [{ kind: 'agent', id, slots }]
      })
    }
    if ('parallel' in item) {
      const [left, right] = item.parallel.map(expand)
      return left.flatMap(first => right.map(second => ({ kind: 'parallel', id, arms: [first, second], join: 'all' })))
    }
    const [left, right] = item.branch.map(arm => expand(arm.track).map(track => ({ cond: arm.when, track })))
    return left.flatMap(first => right.map(second => ({ kind: 'branch', id, arms: [first, second], merge: item.merge })))
  }))
  return expand(plan).map(track => ({ v: 1, id: 'plan', track }))
}
