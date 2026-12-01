import knowledge from '../data/knowledge.json'
import afterSales from '../data/after-sales.json'
import afterSalesAdvice from '../data/after-sales-advice.json'
import entries from '../data/catalog.json'
import levelData from '../data/levels.json'
import type { CatalogEntry, OntologyPack, Policy, Rule } from './schema'
import { isCatalogEntry, isOntologyPack } from './schema/validate'
import type { LayoutRequirement } from './core/levelScore'
import type { Plan } from './core/plan'

export interface Level {
  ontology: OntologyPack
  challenge: Policy
  plans?: Plan[]
  layout?: LayoutRequirement[]
  extensions?: { when: string; rule: Rule }[]
  examples?: { excess: Plan; bypass: Plan }
  variants?: { label: string; ontology: OntologyPack; plans: Plan[] }[]
}

const existing = new Map([knowledge, afterSales, afterSalesAdvice].map(pack => [pack.id, pack]))
type LevelData = Pick<Level, 'layout' | 'extensions'> & {
  ontology: string | OntologyPack
  complexityCap?: number
  plans: Plan[]
  excess: Plan
  bypass: Plan
  variants?: { label: string; ontology: string; plans?: Plan[] }[]
}
const resolveOntology = (value: unknown) => readOntology(typeof value === 'string' ? existing.get(value) : value)
export const levels: Level[] = (levelData as LevelData[]).map(item => {
  const ontology = resolveOntology(item.ontology)
  return {
    ontology,
    challenge: { id: ontology.id.replace('@', '-challenge@'), complexityCap: item.complexityCap },
    plans: item.plans,
    layout: item.layout,
    extensions: item.extensions,
    examples: { excess: item.excess, bypass: item.bypass },
    variants: item.variants?.map(variant => ({
      label: variant.label, ontology: resolveOntology(variant.ontology), plans: variant.plans ?? item.plans,
    })),
  }
})

export function personalLevel(ontology: OntologyPack): Level {
  const complexityCap = Math.max(8, ontology.constraints.length * 2 + 2)
  return { ontology, challenge: { id: `${ontology.id}-challenge@1`, complexityCap } }
}

export const catalog: CatalogEntry[] = entries.map(entry => {
  if (!isCatalogEntry(entry)) throw new Error(`组件条目格式有误（${entry.id}）。`)
  return entry
})
const componentIds = new Set(catalog.map(component => component.id))
if (componentIds.size !== catalog.length) {
  throw new Error('组件 ID 重复。')
}
for (const entry of catalog) {
  if ([...entry.pairs, ...entry.conflicts].some(id => !componentIds.has(id))) {
    throw new Error(`组件关系引用了不存在的 ID（${entry.id}）。`)
  }
}

function readOntology(value: unknown): OntologyPack {
  if (!isOntologyPack(value)) throw new Error('关卡本体包格式有误。')
  return value
}
