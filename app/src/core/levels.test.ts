import { describe, expect, it } from 'vitest'
import { catalog, levels, personalLevel } from '../data'
import type { ArchitectureGraph, OntologyPack, Track } from '../schema'
import { isArchitectureGraph } from '../schema/validate'
import { challengeAward } from './challenge'
import { evaluateLevel } from './levelScore'
import { expandPlan } from './plan'
import { comparePlans, nextPieces, rankPlans, recommend } from './recommend'

const live = { id: 'live@1' }
const graph = (track: Track): ArchitectureGraph => ({ v: 1, id: 'test', track })

describe.each(levels)('$ontology.title', level => {
  const { ontology, layout, challenge } = level
  const plans = rankPlans(level, ontology, catalog)
  const least = recommend(level, ontology, catalog)

  it.each([0, 1])('第 %i 种满分骨架可通关', index => {
    const plan = plans[index]
    expect(plan).toBeDefined()
    expect(isArchitectureGraph(graph(plan.track))).toBe(true)
    expect(plan.result).toMatchObject({ total: 100, match: [100, 100], passed: true })
    if (index === 1) expect(plan.track).not.toEqual(plans[0].track)
  })

  it('典型过度设计的骨架同样满足要求，但复杂度更高、排名落后并盖印章', () => {
    const excess = expandPlan(level.examples!.excess, catalog)[0].track
    const extra = structuredClone(excess).map(item => ({ ...item, id: 'excess-' + item.id }))
    const overbuilt = graph([...least.best!.track, ...extra])
    const result = evaluateLevel(ontology, overbuilt, catalog, live, layout)
    expect(result).toMatchObject({ total: 100, passed: true })
    expect(comparePlans(least.best!, { track: overbuilt.track, result })).toBeLessThan(0)
    expect(result.complexity.total).toBeGreaterThan(least.minimum!)
    expect(challengeAward(result, least.minimum)).toMatchObject({ stars: 1, overkill: true })
  })

  it('绕过关键约束即使在常规模式也失败', () => {
    const bypass = expandPlan(level.examples!.bypass, catalog)[0]
    expect(evaluateLevel(ontology, bypass, catalog, live, layout).passed).toBe(false)
  })
})

it('离线推荐的所有关卡都有动态下界与需求变化说明', () => {
  expect(levels).toHaveLength(9)
  for (const level of levels) {
    const plans = rankPlans(level, level.ontology, catalog)
    const suggestion = recommend(level, level.ontology, catalog)
    expect(suggestion.minimum).toBe(Math.min(...plans.map(plan => plan.result.complexity.total)))
    expect(suggestion.best).toEqual(plans[0])
    expect(suggestion.extensions[0]).toMatch(/^如果.+才需要.+。$/u)
  }
  const advice = levels[1].variants![0]
  const suggestion = recommend(levels[1], advice.ontology, catalog)
  const best = suggestion.best!
  expect(best.track.map(item => item.kind === 'op' && item.component)).toEqual(['lookup@1', 'refund-advice@1'])
  expect(suggestion.extensions.some(text => text.includes('「可以执行退款」') && text.includes('「人工审批」'))).toBe(true)
})

it('陷阱关三步固定链为三星；多加一步降为二星；带智能体降为一星', () => {
  const level = levels.at(-1)!
  const { best, minimum } = recommend(level, level.ontology, catalog)
  const track = best!.track
  expect(track.map(item => item.kind)).toEqual(['op', 'op', 'op'])
  const grade = (track: Track) => challengeAward(evaluateLevel(level.ontology, graph(track), catalog, level.challenge), minimum)
  expect(grade(track)).toMatchObject({ stars: 3, title: '大道至简', overkill: false })
  expect(grade([...track, { kind: 'op', component: 'lookup@1', id: 'extra' }])).toMatchObject({ stars: 2, overkill: false })
  const extra = expandPlan(level.examples!.excess, catalog)[0].track.map(block => ({ ...block, id: 'extra' }))
  expect(grade([...track, ...extra])).toMatchObject({ stars: 1, overkill: true })
  expect(grade(track.slice(1)).stars).toBe(0)
})

it('SQL 生成前、生成后、只读连接三道要求各自不可省', () => {
  const level = levels.find(item => item.ontology.id === 'safe-sql@1')!
  const track = recommend(level, level.ontology, catalog).best!.track
  for (const index of [0, 2, 3]) {
    const result = evaluateLevel(level.ontology, graph(track.filter((_, i) => i !== index)), catalog, live)
    expect(result.passed).toBe(false)
  }
})

it('并行检索的汇总另有一条绕过并行的路径时不通过', () => {
  const level = levels.find(item => item.ontology.id === 'multi-source@1')!
  const [track] = expandPlan([{
    branch: [{ when: '完整', track: level.plans![0] }, { when: '绕过', track: ['sourceSummary'] }], merge: false,
  }], catalog)
  expect(evaluateLevel(level.ontology, track, catalog, live, level.layout)).toMatchObject({ total: 0, hardConflict: true })
})

it('逐块提示知道并行支路的位置，已放入的块不再提示', () => {
  const level = levels.find(item => item.ontology.id === 'multi-source@1')!
  const { best } = recommend(level, level.ontology, catalog)
  const names = new Map(catalog.map(item => [item.id, item]))
  const hints = nextPieces(best!.track, [], names)
  expect(hints.map(text => text.match(/「(.+)」/u)?.[1])).toEqual(['并行', '制度库检索', '案例库检索', '汇总并标注出处'])
  expect(nextPieces(best!.track, best!.track, names)).toEqual([])
})

it('导入规则也能生成显式前置计划，矛盾顺序不会被推荐', () => {
  const pack = structuredClone(levels[1].ontology) satisfies OntologyPack
  const result = recommend(personalLevel(pack), pack, catalog)
  expect(result.best?.result).toMatchObject({ total: 100, passed: true })
  pack.constraints.push({
    id: 'cycle', label: '相反顺序', hard: true, weight: 1, rule: { kind: 'before', first: 'refund', then: 'approve' },
    source: { ref: '测试', quote: '相反顺序' },
  })
  expect(recommend(personalLevel(pack), pack, catalog).best).toBeUndefined()
})

it('导入关卡合并两种能力时仍选择组件更少的组合', () => {
  const pack = levels.find(level => level.ontology.id === 'support-handoff@1')!.ontology
  const reversed = { ...pack, constraints: [...pack.constraints].reverse() }
  const result = recommend(personalLevel(reversed), reversed, catalog)
  expect(result.best?.track.map(item => item.kind === 'op' && item.component)).toEqual(['confidence-check@1', 'support-route@1'])
})
