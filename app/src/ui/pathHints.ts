import { deriveGraph, entryId } from '../core/deriveGraph'
import type { ComponentEntry, OntologyPack, ScoreResult } from '../schema'

export const edgeKey = (from: string, to: string) => JSON.stringify([from, to])

export function pathHints(
  ontology: OntologyPack, result: ScoreResult, graph: ReturnType<typeof deriveGraph>,
  entries: ReadonlyMap<string, ComponentEntry>,
) {
  const sources = new Set<string>()
  const targets = new Set<string>()
  const routes = new Set<string>()
  const prerequisites = new Map<string, string[]>()
  const checks = new Map(result.checks.map(check => [check.id, check]))
  for (const rule of ontology.constraints) {
    if (!rule.hard || rule.rule.kind !== 'before' || checks.get(rule.id)?.state === 'satisfied') continue
    const { first, then } = rule.rule
    sources.add(first)
    const needs = new Set<string>()
    const reachable = new Set<string>()
    const bypass = new Set<string>()
    const parents = new Map<string, string[]>()
    for (const edge of graph.edges) {
      if (edge.kind !== 'flow') continue
      const incoming = parents.get(edge.to) ?? []
      incoming.push(edge.from)
      parents.set(edge.to, incoming)
    }
    for (const node of graph.nodes) {
      if (node.kind === 'delegate') continue
      const incoming = (parents.get(node.id) ?? []).filter(id => reachable.has(id))
      if (node.id !== entryId && !incoming.length) continue
      if (node.kind === 'join' && node.mode === 'all' && incoming.length !== node.arms) continue
      reachable.add(node.id)
      const lacks = node.id === entryId || incoming.some(id => bypass.has(id))
      if (!lacks) continue
      const op = node.kind === 'op' ? entries.get(node.component) : undefined
      const include = (id: string) => entries.get(id)?.capabilities.includes(then)
      if (op?.capabilities.includes(then) || node.kind === 'agent' && Object.entries(node.slots)
        .some(([slot, ids]) => slot !== 'delegate' && ids.some(include))) {
        targets.add(node.id)
        needs.add(node.id)
        const abilities = prerequisites.get(node.id) ?? []
        abilities.push(first)
        prerequisites.set(node.id, abilities)
      }
      if (!(op?.evidence.verified && op.capabilities.includes(first))) bypass.add(node.id)
    }
    const visited = new Set<string>()
    const walk = [...needs]
    while (walk.length) {
      const to = walk.pop()!
      if (visited.has(to)) continue
      visited.add(to)
      for (const from of parents.get(to) ?? []) {
        if (!bypass.has(from)) continue
        routes.add(edgeKey(from, to))
        walk.push(from)
      }
    }
    if (!needs.size) sources.add(then)
  }
  return { sources, targets, routes, prerequisites }
}
