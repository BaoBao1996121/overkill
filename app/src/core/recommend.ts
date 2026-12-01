import { currentLanguage, t } from '../i18n'
import type { Level } from '../data'
import { slotNames, type Block, type CatalogEntry, type OntologyPack, type Rule, type ScoreResult, type SlotName, type Track } from '../schema'
import { evaluateLevel } from './levelScore'
import { emptySlots, expandPlan } from './plan'

export type RankedPlan = { track: Track; result: ScoreResult }
export type Recommendation = { best?: RankedPlan; minimum?: number; extensions: string[] }

export function comparePlans(left: RankedPlan, right: RankedPlan) {
  return right.result.match[0] - left.result.match[0]
    || left.result.complexity.components - right.result.complexity.components
    || left.result.complexity.total - right.result.complexity.total
}

const abilities = (rule: Rule) => rule.kind === 'before' ? [rule.first, rule.then]
  : rule.kind === 'has' ? [rule.capability] : []

function inferTrack(ontology: OntologyPack, catalog: readonly CatalogEntry[], hardOnly: boolean): Track | undefined {
  const rules = ontology.constraints.filter(item => !hardOnly || item.hard).map(item => item.rule)
  const required = new Set(rules.flatMap(abilities))
  const order = rules.flatMap(rule => rule.kind === 'before' ? [rule] : [])
  const prerequisites = new Set(order.map(rule => rule.first))
  const excludes = rules.flatMap(rule => rule.kind === 'forbidTogether' ? [rule.components] : [])
  const distinguished = new Set(excludes.flat())
  const alternatives = new Set<string>()
  const choices = catalog.flatMap(component => {
    if (!component.evidence.verified) return []
    const explicit = component.placements.includes('op')
    const slots = slotNames.filter(slot => component.placements.includes(slot))
    const covers = component.capabilities.filter(ability => required.has(ability) && (explicit || !prerequisites.has(ability)))
    const key = JSON.stringify([explicit ? 'op' : slots, [...covers].sort(), distinguished.has(component.id) ? component.id : null])
    if (!covers.length || alternatives.has(key)) return []
    alternatives.add(key)
    return [{ component, covers, explicit, slots }]
  })
  type Choice = (typeof choices)[number]
  const byAbility = new Map([...required].map(ability => [ability, choices.filter(item => item.covers.includes(ability))]))
  const needs = (item: Choice) => order.filter(rule => item.component.capabilities.includes(rule.then)).map(rule => rule.first)
  function arrange(items: Choice[]): Track | undefined {
    const ops = items.filter(item => item.explicit)
    const agents = items.filter(item => !item.explicit)
    const track: Track = []
    const provided = new Set<string>()
    const id = () => `plan-${track.length + 1}`
    while (ops.length) {
      const index = ops.findIndex(item => needs(item).every(ability => provided.has(ability)))
      if (index < 0) return undefined
      const [item] = ops.splice(index, 1)
      track.push({ kind: 'op', id: id(), component: item.component.id })
      item.component.capabilities.forEach(ability => provided.add(ability))
    }
    const group: ReturnType<typeof emptySlots>[] = []
    const onlyOne = (slot: SlotName) => slot === 'runtime' || slot === 'memory'
    for (const item of agents) {
      if (needs(item).some(ability => !provided.has(ability))) return undefined
      const open = item.slots.find(slot => !onlyOne(slot))
      const slot = open ?? item.slots[0]
      const slots = group.find(groupSlots => open || !groupSlots[slot].length) ?? emptySlots()
      if (!group.includes(slots)) group.push(slots)
      slots[slot].push(item.component.id)
    }
    for (const slots of group) track.push({ kind: 'agent', id: id(), slots })
    return track
  }
  let best: { track: Track; parts: number; agents: number } | undefined
  function search(items: Choice[], remaining: Set<string>) {
    if (best && items.length > best.parts) return
    if (!remaining.size) {
      const track = arrange(items)
      if (!track) return
      const agents = track.filter(item => item.kind === 'agent').length
      if (!best || items.length < best.parts || agents < best.agents) best = { track, parts: items.length, agents }
      return
    }
    if (best && items.length === best.parts) return
    const ability = [...remaining].sort((a, b) => byAbility.get(a)!.length - byAbility.get(b)!.length)[0]
    const options = byAbility.get(ability)!.filter(({ component }) => !excludes.some(pair =>
      pair.includes(component.id) && items.some(item => pair.includes(item.component.id) && item.component.id !== component.id)))
    options.sort((a, b) => b.covers.filter(need => remaining.has(need)).length - a.covers.filter(need => remaining.has(need)).length)
    for (const item of options) {
      const next = new Set(remaining)
      item.covers.forEach(need => next.delete(need))
      search([...items, item], next)
    }
  }
  search([], required)
  return best?.track
}

export function rankPlans(level: Level, ontology: OntologyPack, catalog: readonly CatalogEntry[]): RankedPlan[] {
  const variant = level.variants?.find(item => item.ontology.id === ontology.id)
  const plans = variant?.plans ?? level.plans
  const drafts = plans ? plans.flatMap(plan => expandPlan(plan, catalog))
    : [false, true].flatMap(hardOnly => {
      const track = inferTrack(ontology, catalog, hardOnly)
      return track ? [{ v: 1 as const, id: 'plan', track }] : []
    })
  const unique = new Set<string>()
  return drafts.flatMap(graph => {
    const key = JSON.stringify(graph.track)
    if (unique.has(key)) return []
    unique.add(key)
    const result = evaluateLevel(ontology, graph, catalog, level.challenge, level.layout)
    return result.passed ? [{ track: graph.track, result }] : []
  }).sort(comparePlans)
}

export function recommend(level: Level, ontology: OntologyPack, catalog: readonly CatalogEntry[]): Recommendation {
  const plans = rankPlans(level, ontology, catalog)
  const best = plans[0]
  if (!best) return { extensions: [] }
  const graph = { v: 1 as const, id: 'plan', track: best.track }
  function meets(rule: Rule) {
    const hypothetical: OntologyPack = { ...ontology, constraints: [{
      id: 'extension', hard: true, label: '需求变化', weight: 1, rule, source: { ref: '需求变化', quote: '需求变化' },
    }] }
    return evaluateLevel(hypothetical, graph, catalog, { id: 'extension' }).passed
  }
  const names = (ability: string, asStep = false) => catalog.filter(item => item.evidence.verified
    && item.capabilities.includes(ability) && (!asStep || item.placements.includes('op')))
    .slice(0, 2).map(item => t(item.name)).join(currentLanguage() === 'en' ? ' or ' : '」或「')
  function explain(when: string, rule: Rule): string[] {
    if (rule.kind === 'forbidTogether' || meets(rule)) return []
    if (rule.kind === 'has') {
      const components = names(rule.capability)
      return components ? [t('如果{0}，才需要加「{1}」。', when, components)] : []
    }
    const first = names(rule.first, true)
    const then = names(rule.then)
    if (!first || !then) return []
    const relation = meets({ kind: 'has', capability: rule.then })
      ? t('把「{0}」放在「{1}」之前', first, then)
      : t('先加「{0}」，再加「{1}」', first, then)
    return [t('如果{0}，才需要{1}。', when, relation)]
  }
  const extensions = (level.extensions ?? []).flatMap(({ when, rule }) => explain(t(when), rule))
  for (const variant of level.variants ?? []) {
    if (variant.ontology.id === ontology.id) continue
    for (const item of variant.ontology.constraints) {
      if (item.hard && item.rule.kind === 'before') extensions.push(...explain(t('业务要求改为「{0}」', t(variant.label)), item.rule))
    }
  }
  if (!level.plans && !extensions.length) {
    const placed = new Set(best.track.flatMap(block => block.kind === 'op' ? [block.component]
      : block.kind === 'agent' ? Object.values(block.slots).flat() : []))
    const related = new Set(catalog.filter(item => placed.has(item.id)).flatMap(item => item.pairs))
    const candidate = catalog.find(item => related.has(item.id) && !placed.has(item.id) && item.evidence.verified
      && item.capabilities.some(capability => !meets({ kind: 'has', capability })))
    if (candidate) extensions.push(t('如果适用场景变成「{0}」，才需要加「{1}」。', candidate.fit[0].replace(/。$/u, ''), t(candidate.name)))
  }
  return { best, minimum: Math.min(...plans.map(({ result }) => result.complexity.total)), extensions }
}

export function nextPieces(expected: Track, current: Track, catalog: ReadonlyMap<string, CatalogEntry>) {
  const hints: string[] = []
  const labels = { agent: '智能体', parallel: '并行', branch: '分支' }
  const slots = { runtime: '运行时', tools: '工具', memory: '记忆', guardrails: '护栏', delegate: '委派' }
  const name = (id: string) => t(catalog.get(id)?.name ?? id)
  function walk(reference: Track, actual: Track, lane: string) {
    let cursor = 0
    for (const [index, block] of reference.entries()) {
      const match = (candidate: Block) => candidate.kind === block.kind
        && (block.kind !== 'op' || candidate.kind === 'op' && candidate.component === block.component)
      const found = actual.findIndex((item, position) => position >= cursor && match(item))
      const existing = actual[found]
      if (existing) cursor = found + 1
      const position = t('{0}第 {1} 步', lane, index + 1)
      if (!existing) hints.push(t('{0}放「{1}」。', position, block.kind === 'op' ? name(block.component) : t(labels[block.kind])))
      if (block.kind === 'agent') {
        for (const slot of slotNames) {
          for (const id of block.slots[slot]) {
            if (existing?.kind !== 'agent' || !existing.slots[slot].includes(id)) {
              hints.push(t('{0}的{1}槽挂「{2}」。', position, t(slots[slot]), name(id)))
            }
          }
        }
      } else if (block.kind === 'parallel') {
        block.arms.forEach((arm, armIndex) => walk(arm, existing?.kind === 'parallel' ? existing.arms[armIndex] : [],
          t('{0}，并行支路 {1}，', position, armIndex + 1)))
      } else if (block.kind === 'branch') {
        block.arms.forEach((arm, armIndex) => walk(arm.track, existing?.kind === 'branch' ? existing.arms[armIndex].track : [],
          t('{0}，「{1}」支路，', position, t(arm.cond))))
      }
    }
  }
  walk(expected, current, t('主轨道'))
  return hints
}

