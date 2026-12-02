import { describe, expect, test } from 'vitest'
import { approachesV2, architectureV2 } from '../dataV2'
import { isStep, type Design, type Puzzle } from '../schema/v2'
import { isDesign, readV2Data } from '../schema/validateV2'
import { compareCosts, makeScorer, type Costs } from './v2Score'
import { solvePuzzle, type SearchResult } from './v2Solve'
import { sequence } from './v2Space'
import { designKey } from './v2Tree'
import { isV2Share, readV2Share, shareV2 } from '../export/v2Export'

// Independently derived from the required stages and the fixture cost profiles.
const ceilings: [number, number, number, number][] = [
  [0, .138, 900, 4], [0, .125, 105, 2], [0, .19, 900, 2], [0, .28, 3900, 3],
  [1, .284, 3910, 4], [1, .286, 3915, 5], [1, .271, 3915, 7],
  [1, .3025, 3915, 9], [1, .3145, 3915, 9], [0, .125, 105, 2],
]
const solutions = new Map<string, SearchResult>()
function solution(puzzle: Puzzle): SearchResult {
  const existing = solutions.get(puzzle.id)
  if (existing) return existing
  const result = solvePuzzle(puzzle, approachesV2)
  solutions.set(puzzle.id, result)
  return result
}
function expectedCosts(index: number): Costs {
  const [infrastructure, fee, latency, blocks] = ceilings[index]
  return { infrastructure, fee, latency, blocks }
}

describe.each(architectureV2.puzzles.map((puzzle, index) => ({ puzzle, index, name: puzzle.id })))('$name', ({ puzzle, index }) => {
  const scorer = makeScorer(puzzle, approachesV2)

  test('搜索完毕并记录规模与耗时', () => {
    const result = solution(puzzle)
    expect(result.exhausted).toBe(true)
    expect(result.proven).toBe(true)
    expect(result.best.length).toBeGreaterThan(0)
    expect(result.stats.combinations).toBeGreaterThan(0)
    expect(result.stats.evaluated).toBeGreaterThan(0)
    expect(result.stats.elapsedMs).toBeGreaterThan(0)
  }, 20_000)

  test('全部推荐通过判卷，且达到手算最小成本', () => {
    const result = solution(puzzle)
    expect(result.costs).toEqual(expectedCosts(index))
    expect(new Set(result.best.map(item => designKey(item.design))).size).toBe(result.best.length)
    for (const item of result.best) {
      expect(scorer.score(item.design, result)).toMatchObject({ passed: true, stars: 3, costs: result.costs })
    }
    expect(result.nearMisses.length).toBeGreaterThan(0)
    for (const item of result.nearMisses) {
      expect(scorer.evaluate(item.design).passed).toBe(true)
      expect(compareCosts(item.costs, result.costs!, puzzle.priorities)).toBeGreaterThan(0)
    }
  })

  test('典型过度设计能用，但排在最优解之后', () => {
    const result = solution(puzzle)
    const score = scorer.score(puzzle.examples.overdesign, result)
    expect(score.passed).toBe(true)
    expect(score.stars).toBeLessThan(3)
    expect(compareCosts(score.costs, result.costs!, puzzle.priorities)).toBeGreaterThan(0)
  })

  test('少一块的反例交卷失败并指出对应样例', () => {
    const score = scorer.score(puzzle.examples.missing, solution(puzzle))
    expect(score.passed).toBe(false)
    expect(score.stars).toBe(0)
    expect(score.failures.length).toBeGreaterThan(0)
  })

  test('优于旧推荐时给最高星并暂停已证最优标记', () => {
    const oldRecommendation = scorer.score(puzzle.examples.overdesign)
    expect(scorer.score(solution(puzzle).best[0].design, { proven: true, costs: oldRecommendation.costs }))
      .toMatchObject({ passed: true, stars: 3, proven: false, beatsRecommendation: true })
  })
})

const puzzle = (id: string) => architectureV2.puzzles.find(item => item.id === id)!

test('并列的条件分支全部保留，移除图片路线会指出扫描样例', () => {
  const task = puzzle('learn-ocr')
  const result = solution(task)
  expect(result.best).toHaveLength(3)
  for (const { design } of result.best) {
    const branch = design.root.items.find(item => !isStep(item) && item.kind === 'route')
    expect(branch).toBeDefined()
    const score = makeScorer(task, approachesV2).score(design)
    expect(score.deletions.some(change => change.failures.some(failure => failure.id === 'scan'))).toBe(true)
  }
})

test('未标类型走兜底，删除兜底只影响查进度的样例', () => {
  const task = puzzle('intake-choice')
  const scorer = makeScorer(task, approachesV2)
  const design = solution(task).best[0].design
  expect(scorer.score(design).deletions.find(change => change.id.endsWith(':fallback'))?.failures.map(failure => failure.id))
    .toEqual(['return', 'status'])
})

test('两份独立资料串行超出 P95，并行在汇合后生成回执', () => {
  const task = puzzle('intake-parallel')
  const scorer = makeScorer(task, approachesV2)
  const design = solution(task).best[0].design
  const root = sequence(design.root.items.map(item => {
    if (isStep(item) || item.kind !== 'route') return item
    return { ...item, cases: item.cases.map(arm => ({
      ...arm, track: sequence(arm.track.items.flatMap(child => !isStep(child) && child.kind === 'all'
        ? child.lanes.flatMap(lane => lane.items) : [child])),
    })) }
  }))
  const slower = scorer.score({ ...design, root })
  expect(slower.costs.latency - expectedCosts(7).latency).toBe(3000)
  expect(slower.failures.map(failure => failure.id)).toEqual(['clean', 'alias', 'scan', 'legacy'])
  expect(slower.failures.every(failure => failure.reasons.some(reason => reason.includes('P95')))).toBe(true)
})

test('同一状态服务只计一次，记忆绑定需要实际执行', () => {
  const task = puzzle('intake-resume')
  const { design } = solution(task).best[0]
  const scorer = makeScorer(task, approachesV2)
  expect(scorer.score(design).costs.infrastructure).toBe(1)
  expect(scorer.score({ ...design, memory: { ...design.memory!, writeAt: '不存在' } }).error).toMatch(/记忆/)
  const earlyWrite = { ...design, memory: { ...design.memory!, writeAt: design.root.items[0].id } }
  expect(scorer.score(earlyWrite).failures.find(item => item.id === 'clean')?.reasons.join()).toMatch(/写入/)
})

test('按总流量检查共用容量，并用单次最高值检查预算', () => {
  const task = puzzle('intake-tools')
  const design = solution(task).best[0].design
  const limited = { ...task, redlines: { ...task.redlines, peakRps: 91, budgetMilli: 300 } }
  const { failures } = makeScorer(limited, approachesV2).score(design)
  expect(failures).toHaveLength(6)
  expect(failures.some(item => item.reasons.some(reason => reason.includes('容量')))).toBe(true)
  expect(failures.some(item => item.reasons.some(reason => reason.includes('单次费用')))).toBe(true)
})

test('停止搜索时不给已证最优，即使恰好找到可行解', () => {
  const task = puzzle('learn-json')
  const result = solvePuzzle(task, approachesV2, solution(task).stats.states - 1)
  expect(result.best.length).toBeGreaterThan(0)
  expect(result.exhausted).toBe(false)
  expect(result.proven).toBe(false)
})

test('校验数据版本、未知成本与方案结构上限', () => {
  expect(() => readV2Data({ ...architectureV2, v: 1 })).toThrow(/字段/)
  const task = puzzle('learn-json')
  const design: Design = { v: 2, root: sequence(Array.from({ length: 6 }, (_, index) => ({
    id: `s${index}`, approachId: 'native-text',
  }))) }
  expect(isDesign(design, task, approachesV2)).toBe(false)
  expect(isDesign({ v: 2, root: sequence([{ kind: 'all', id: 'parallel', lanes: [sequence(), sequence()], join: 'all' }]) },
    task, approachesV2)).toBe(false)
  const profile = { approachId: 'structured', capacityRps: 100 }
  expect(() => readV2Data({ ...architectureV2, puzzles: [{ ...task, candidates: [profile] }] })).toThrow(/计分假设/)
})

test('分享链接保留语言选择并还原分支和底座', async () => {
  const task = puzzle('intake-tools')
  const { design } = solution(task).best[0]
  const link = await shareV2('https://example.test/overkill/?lang=en', task, design)
  expect(link.searchParams.get('lang')).toBe('en')
  expect(isV2Share(link.hash)).toBe(true)
  await expect(readV2Share(link.hash)).resolves.toEqual({ puzzle: task, design })
})

test('拒绝格式损坏和引用错误做法的分享链接', async () => {
  await expect(readV2Share('#design=broken!')).rejects.toThrow(/分享链接/)
  const task = puzzle('learn-json')
  const bad = { v: 2 as const, root: sequence([{ id: 'test', approachId: 'unknown' }]) }
  const link = await shareV2('https://example.test/overkill/', task, bad)
  await expect(readV2Share(link.hash)).rejects.toThrow(/方案无效/)
})
