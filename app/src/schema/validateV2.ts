import {
  capabilities, categories, latencyMs, limits, priorities, selectionKey,
  type Approach, type Candidate, type Design, type Project, type Puzzle, type V2Data,
} from './v2'
import { t } from '../i18n'

type RecordValue = Record<string, unknown>
const record = (value: unknown): value is RecordValue =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())
const id = (value: unknown): value is string => text(value) && /^[\w-]+$/u.test(value)
const list = (value: unknown, test: (item: unknown) => boolean): value is unknown[] =>
  Array.isArray(value) && value.every(test)
const unique = (values: readonly unknown[]) => new Set(values).size === values.length
const uniqueList = (value: unknown, test: (item: unknown) => boolean): value is unknown[] =>
  list(value, test) && unique(value)
const oneOf = (value: unknown, choices: readonly unknown[]) => choices.includes(value)
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const positive = (value: unknown): value is number => count(value) && value > 0
const url = (value: unknown): value is string => text(value) && URL.canParse(value) && new URL(value).protocol === 'https:'
const date = (value: unknown): value is string => text(value) && /^\d{4}-\d{2}-\d{2}$/u.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
const evidence = (value: unknown) => record(value) && url(value.evidence_url) && date(value.checkedAt)
const flag = (value: unknown) => oneOf(value, capabilities)
const band = (value: unknown) => oneOf(value, Object.keys(latencyMs))
const services = (value: unknown) => uniqueList(value, id) && value.length <= 4
const tier = (value: unknown, test: (item: unknown) => boolean) => record(value)
  && (value.value === null ? value.evidence_url === null && value.checkedAt === null && value.note === '未测'
    : test(value.value) && evidence(value) && text(value.note))

function isApproach(value: unknown): value is Approach {
  return record(value) && id(value.id) && text(value.name) && oneOf(value.category, categories)
    && record(value.capabilities) && Object.entries(value.capabilities).every(([key, enabled]) =>
      flag(key) && typeof enabled === 'boolean')
    && evidence(value.evidence) && tier(value.infrastructure, services) && tier(value.latency, band)
    && tier(value.fee, count)
    && tier(value.effort, item => oneOf(item, ['片段', '单个示例文件', '多个示例文件']))
    && text(value.fit) && text(value.avoid) && uniqueList(value.projectIds, id)
    && record(value.en) && text(value.en.name) && text(value.en.fit) && text(value.en.avoid)
}

function isProject(value: unknown): value is Project {
  if (!record(value) || !id(value.id) || !text(value.name) || !evidence(value.evidence)
    || typeof value.verified !== 'boolean' || !(value.repository === null || url(value.repository))
    || !(value.license === null || text(value.license)) || !(value.licenseUrl === null || url(value.licenseUrl))
    || !(value.stars === null || count(value.stars))
    || !(value.archived === undefined || typeof value.archived === 'boolean')) return false
  const release = value.release
  if (release !== null && (!record(release) || !url(release.url)
    || !(release.version === null || text(release.version))
    || !(release.publishedAt === null || date(release.publishedAt)))) return false
  return !value.verified || url(value.repository) && text(value.license) && url(value.licenseUrl)
    && count(value.stars) && record(release) && text(release.version)
}

function isCandidate(value: unknown): value is Candidate {
  return record(value) && id(value.approachId) && (value.projectId === undefined || id(value.projectId))
    && (value.services === undefined || services(value.services)) && (value.feeMilli === undefined || count(value.feeMilli))
    && (value.latency === undefined || band(value.latency)) && positive(value.capacityRps)
}

function isSample(value: unknown): boolean {
  return record(value) && id(value.id) && text(value.label) && text(value.labelEn) && positive(value.share)
    && record(value.facts) && Object.values(value.facts).every(text)
    && uniqueList(value.requires, flag)
    && (value.forbids === undefined || uniqueList(value.forbids, flag)
      && value.forbids.every(item => !(value.requires as unknown[]).includes(item)))
    && (value.before === undefined || list(value.before, pair =>
      Array.isArray(pair) && pair.length === 2 && unique(pair) && pair.every(flag)
      && pair.every(item => (value.requires as unknown[]).includes(item))))
    && (value.memory === undefined || record(value.memory)
      && (flag(value.memory.readBefore) || flag(value.memory.writeAfter))
      && (value.memory.readBefore === undefined || flag(value.memory.readBefore))
      && (value.memory.writeAfter === undefined || flag(value.memory.writeAfter)))
}

function isPuzzle(value: unknown): value is Puzzle {
  if (!record(value) || !id(value.id) || !text(value.title) || !text(value.industry)
    || !oneOf(value.kind, ['tutorial', 'progression', 'subtraction'])
    || (value.kind === 'progression' ? !id(value.previous) || !text(value.change)
      : value.previous !== undefined || value.change !== undefined)
    || !list(value.facts, text) || !value.facts.length || !record(value.example)
    || !record(value.en) || !text(value.en.title) || !text(value.en.industry) || !text(value.en.assumptions)
    || !text(value.en.knowledgeUpdates) || !list(value.en.facts, text) || value.en.facts.length !== value.facts.length
    || (value.kind === 'progression' ? !text(value.en.change) : value.en.change !== undefined)
    || !record(value.en.example) || !text(value.en.example.input) || !text(value.en.example.output)
    || !text(value.example.input) || !text(value.example.output)
    || !record(value.limits) || !Object.entries(limits).every(([key, max]) => {
      const limit = (value.limits as RecordValue)[key]
      const minimum = key === 'lanes' ? 2 : key === 'depth' ? 0 : 1
      return count(limit) && limit >= minimum && limit <= max
    })
    || !record(value.redlines) || !positive(value.redlines.peakRps) || !positive(value.redlines.p95Ms)
    || !count(value.redlines.budgetMilli) || !text(value.redlines.knowledgeUpdates)
    || !Array.isArray(value.samples) || value.samples.length < 5 || value.samples.length > 8
    || !value.samples.every(isSample) || !unique(value.samples.map(sample => sample.id))
    || value.samples.reduce((total, sample) => total + sample.share, 0) !== 100
    || !uniqueList(value.priorities, item => oneOf(item, priorities)) || value.priorities.length !== priorities.length
    || !record(value.routeFields) || !text(value.assumptions)
    || !Array.isArray(value.candidates) || !value.candidates.length || !value.candidates.every(isCandidate)
    || !unique(value.candidates.map(selectionKey)) || !record(value.examples)
    || (value.kind === 'subtraction' ? value.examples.starter === undefined : value.examples.starter !== undefined)) return false
  return Object.entries(value.routeFields).every(([field, choices]) => id(field)
    && uniqueList(choices, text) && choices.length > 0 && choices.length <= 8)
}

export function designError(value: unknown, puzzle: Puzzle, approaches: ReadonlyMap<string, Approach>): string | undefined {
  const choices = new Set(puzzle.candidates.map(selectionKey))
  const used = new Set<string>()
  const steps = new Set<string>()
  function pick(item: RecordValue, category?: 'runtime' | 'memory'): boolean {
    if (!id(item.approachId) || !(item.projectId === undefined || id(item.projectId))) return false
    const approach = approaches.get(item.approachId)
    return Boolean(approach && choices.has(selectionKey({ approachId: item.approachId, projectId: item.projectId }))
      && (category ? approach.category === category : approach.category !== 'runtime' && approach.category !== 'memory'))
  }
  function track(lane: unknown, depth: number): lane is { kind: 'seq'; items: unknown[] } {
    if (!record(lane) || lane.kind !== 'seq' || !Array.isArray(lane.items) || lane.items.length > puzzle.limits.steps) return false
    return lane.items.every(item => {
      if (!record(item) || !id(item.id) || used.has(item.id)) return false
      used.add(item.id)
      if (!Object.hasOwn(item, 'kind')) {
        steps.add(item.id)
        return steps.size <= puzzle.limits.steps && pick(item)
      }
      if (depth >= puzzle.limits.depth) return false
      if (item.kind === 'all') return item.join === 'all' && Array.isArray(item.lanes)
        && item.lanes.length >= 2 && item.lanes.length <= puzzle.limits.lanes
        && item.lanes.every(lane => track(lane, depth + 1) && lane.items.length > 0)
      if (item.kind !== 'route' || !id(item.field) || !Object.hasOwn(puzzle.routeFields, item.field)
        || !Array.isArray(item.cases) || item.cases.length < 1 || item.cases.length >= puzzle.limits.lanes) return false
      const available = puzzle.routeFields[item.field]
      const seen = new Set<string>()
      return item.cases.every(arm => record(arm) && Array.isArray(arm.values) && arm.values.length > 0
        && arm.values.every(choice => {
          if (!available.includes(choice) || seen.has(choice)) return false
          seen.add(choice)
          return true
        }) && track(arm.track, depth + 1) && arm.track.items.length > 0) && track(item.fallback, depth + 1)
    })
  }
  if (!record(value) || value.v !== 2 || !track(value.root, 0)) {
    return t('这个落点或分支超出了本题允许的范围。', 'This placement or branch is outside the puzzle limits.')
  }
  if (value.runtime !== undefined && (!record(value.runtime) || !pick(value.runtime, 'runtime'))) {
    return t('本题不能使用这个运行时。', 'This runtime is unavailable for this puzzle.')
  }
  if (value.memory !== undefined && (!record(value.memory) || !pick(value.memory, 'memory')
    || !id(value.memory.readAt) || !steps.has(value.memory.readAt)
    || !id(value.memory.writeAt) || !steps.has(value.memory.writeAt))) {
    return t('记忆需要指定有效的读、写步骤。', 'Memory needs valid read and write steps.')
  }
}

export function readV2Data(value: unknown): V2Data {
  if (!record(value) || value.v !== 2 || !Array.isArray(value.approaches) || !value.approaches.every(isApproach)
    || !Array.isArray(value.projects) || !value.projects.every(isProject)
    || !Array.isArray(value.puzzles) || !value.puzzles.every(isPuzzle)) throw new Error('v2 数据字段无效。')
  const data: V2Data = { v: 2, approaches: value.approaches, projects: value.projects, puzzles: value.puzzles }
  const approaches = new Map(data.approaches.map(item => [item.id, item]))
  const projects = new Map(data.projects.map(item => [item.id, item]))
  const puzzles = new Map(data.puzzles.map(item => [item.id, item]))
  if (approaches.size !== data.approaches.length || projects.size !== data.projects.length
    || puzzles.size !== data.puzzles.length) throw new Error('v2 数据 ID 重复。')
  const referenced = new Set(data.approaches.flatMap(item => item.projectIds))
  if (referenced.size !== projects.size || [...referenced].some(item => !projects.has(item))) throw new Error('做法与项目引用不一致。')
  for (const [index, puzzle] of data.puzzles.entries()) {
    if (puzzle.previous && data.puzzles[index - 1]?.id !== puzzle.previous) {
      throw new Error(`${puzzle.id} 的上一题无效。`)
    }
    for (const candidate of puzzle.candidates) {
      const approach = approaches.get(candidate.approachId)
      if (!approach || candidate.projectId && !approach.projectIds.includes(candidate.projectId)
        || (candidate.services ?? approach.infrastructure.value) === null
        || (candidate.feeMilli ?? approach.fee.value) === null
        || (candidate.latency ?? approach.latency.value) === null) throw new Error(`${puzzle.id} 候选缺少引用或题内计分假设。`)
    }
    for (const [key, design] of Object.entries(puzzle.examples)) {
      const error = designError(design, puzzle, approaches)
      if (error) throw new Error(`${puzzle.id} ${key}：${error}`)
    }
  }
  return data
}

export function isDesign(value: unknown, puzzle: Puzzle, approaches: ReadonlyMap<string, Approach>): value is Design {
  return designError(value, puzzle, approaches) === undefined
}
