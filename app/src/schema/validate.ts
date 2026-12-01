import {
  checkStates, componentCategories, slotNames,
  type ArchitectureGraph, type CatalogEntry, type ComponentEntry, type OntologyPack, type ScoreResult,
} from './index'

type RecordValue = Record<string, unknown>
const record = (value: unknown): value is RecordValue =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const nonempty = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(nonempty)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const versioned = (value: unknown): value is RecordValue => record(value) && value.v === 1
const source = (value: unknown) => record(value) && nonempty(value.ref) && nonempty(value.quote)
  && (value.context === undefined || nonempty(value.context))
const distinct = (values: unknown[]) => new Set(values).size === values.length
const percent = (value: unknown): value is number => finite(value) && value >= 0 && value <= 100
const count = (value: unknown): value is number => finite(value) && Number.isSafeInteger(value) && value >= 0
const httpsUrl = (value: unknown): value is string =>
  nonempty(value) && URL.canParse(value) && new URL(value).protocol === 'https:'
const date = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value)
}
const han = /\p{Script=Han}/u

function isRule(value: unknown): boolean {
  if (!record(value)) return false
  switch (value.kind) {
    case 'has': return nonempty(value.capability)
    case 'before': return nonempty(value.first) && nonempty(value.then) && value.first !== value.then
    case 'forbidTogether':
      return strings(value.components) && value.components.length === 2 && distinct(value.components)
    default: return false
  }
}

export function isOntologyPack(value: unknown): value is OntologyPack {
  if (!versioned(value) || !nonempty(value.id) || !nonempty(value.title)) return false
  if (!Array.isArray(value.facts) || !Array.isArray(value.constraints) || value.constraints.length === 0) return false
  if (value.review !== undefined && (!Array.isArray(value.review) || !value.review.every(source))) return false
  if (value.entities !== undefined && (!Array.isArray(value.entities) || !value.entities.every(entity =>
    record(entity) && (entity.kind === 'role' || entity.kind === 'object') && nonempty(entity.label) && source(entity.source)))) return false
  return value.facts.every(fact => record(fact) && nonempty(fact.id) && nonempty(fact.text) && source(fact.source))
    && value.constraints.every(item => record(item) && nonempty(item.id) && nonempty(item.label)
      && typeof item.hard === 'boolean' && finite(item.weight) && item.weight > 0 && isRule(item.rule) && source(item.source)
      && (item.note === undefined || nonempty(item.note)))
    && distinct([...value.facts, ...value.constraints].map(item => item.id))
    && Number.isFinite(value.constraints.reduce((sum, item) => sum + item.weight, 0))
}

export function isComponentEntry(value: unknown): value is ComponentEntry {
  if (!versioned(value) || !nonempty(value.id) || !nonempty(value.name)) return false
  if (!nonempty(value.description) && !nonempty(value.summary)) return false
  if (value.description !== undefined && !nonempty(value.description)) return false
  if (value.summary !== undefined && !nonempty(value.summary)) return false
  const { placements, capabilities, evidence, triggers } = value
  return strings(placements) && placements.length > 0 && distinct(placements)
    && placements.every(place => place === 'op' || slotNames.some(slot => slot === place))
    && strings(capabilities) && distinct(capabilities)
    && (triggers === undefined || record(triggers) && Object.entries(triggers).every(([key, terms]) =>
      capabilities.includes(key) && strings(terms) && terms.length > 0))
    && record(evidence) && nonempty(evidence.note) && typeof evidence.verified === 'boolean'
    && httpsUrl(evidence.url)
}

export function isCatalogEntry(value: unknown): value is CatalogEntry {
  if (!record(value)) return false
  const { category, summary, fit, avoid, pairs, conflicts, complexity, evidence } = value
  if (!isComponentEntry(value)) return false
  const { triggers, capabilities } = value
  if (!componentCategories.some(item => item === category) || !nonempty(summary) || !han.test(summary)) return false
  if (!strings(fit) || !fit.length || !strings(avoid) || !avoid.length) return false
  if (!strings(pairs) || !strings(conflicts) || !distinct(pairs) || !distinct(conflicts)
    || pairs.includes(value.id) || conflicts.includes(value.id) || pairs.some(id => conflicts.includes(id))) return false
  if (!count(complexity) || complexity < 1 || complexity > 5) return false
  if (!capabilities.length || !triggers || !capabilities.every(capability => {
    const terms = triggers[capability]
    return terms?.some(term => han.test(term)) && terms.some(term => !han.test(term) && /[a-z]/iu.test(term))
  })) return false
  if (!record(evidence) || !date(evidence.checkedAt)
    || !(evidence.repository === null || httpsUrl(evidence.repository))
    || !(evidence.license === null && evidence.licenseUrl === null || nonempty(evidence.license) && httpsUrl(evidence.licenseUrl))
    || !(evidence.stars === null || count(evidence.stars) && evidence.repository !== null)) return false
  const { release } = evidence
  if (release !== null && !(record(release) && httpsUrl(release.url)
    && (release.version === null || nonempty(release.version))
    && (release.version !== null || release.publishedAt !== null)
    && (release.publishedAt === null || date(release.publishedAt) && release.publishedAt <= evidence.checkedAt))) return false
  return category === 'step' || !value.evidence.verified
    || evidence.license !== null && release !== null && evidence.stars !== null
}

export function isArchitectureGraph(value: unknown): value is ArchitectureGraph {
  if (!versioned(value) || !nonempty(value.id)) return false
  const ids = new Set<string>()
  function track(items: unknown): boolean {
    return Array.isArray(items) && items.every(item => {
      if (!record(item) || !nonempty(item.id) || item.id.startsWith('$') || ids.has(item.id)) return false
      ids.add(item.id)
      switch (item.kind) {
        case 'op': return nonempty(item.component)
        case 'agent': {
          const slots = item.slots
          return record(slots) && Object.keys(slots).length === slotNames.length && slotNames.every(slot => {
            const entries = slots[slot]
            return strings(entries) && distinct(entries)
              && ((slot !== 'runtime' && slot !== 'memory') || entries.length <= 1)
          })
        }
        case 'parallel':
          return item.join === 'all' && Array.isArray(item.arms) && item.arms.length === 2 && item.arms.every(track)
        case 'branch':
          return typeof item.merge === 'boolean' && Array.isArray(item.arms) && item.arms.length === 2
            && item.arms.every(arm => record(arm) && nonempty(arm.cond) && track(arm.track))
        default: return false
      }
    })
  }
  return track(value.track)
}

export function isScoreResult(value: unknown): value is ScoreResult {
  if (!versioned(value) || !nonempty(value.caseId) || !nonempty(value.graphId) || !nonempty(value.policyId)) return false
  const { checks, match, confidence, complexity, total } = value
  return Array.isArray(checks) && checks.every(check => record(check) && nonempty(check.id)
    && nonempty(check.reason) && checkStates.some(state => state === check.state))
    && distinct(checks.map(check => check.id))
    && Array.isArray(match) && match.length === 2 && percent(match[0]) && percent(match[1]) && match[0] <= match[1]
    && percent(confidence) && percent(total)
    && record(complexity) && count(complexity.blocks) && count(complexity.components) && count(complexity.total)
    && complexity.total >= complexity.blocks && complexity.total >= complexity.components
    && typeof value.hardConflict === 'boolean' && typeof value.overBudget === 'boolean'
    && typeof value.passed === 'boolean'
}
