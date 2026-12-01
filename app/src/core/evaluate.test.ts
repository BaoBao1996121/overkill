import { describe, expect, it } from 'vitest'
import { catalog, levels } from '../data'
import type { Agent, ArchitectureGraph, Branch, Op, Parallel, Track } from '../schema'
import { isArchitectureGraph, isComponentEntry, isOntologyPack, isScoreResult } from '../schema/validate'
import { armId, delegateId, deriveGraph, entryId, exitId, joinId } from './deriveGraph'
import { compareScores, evaluate } from './evaluate'

const [knowledge, afterSales] = levels
const standard = { id: 'live@1' }
const op = (name: string, id = name): Op => ({ id, kind: 'op', component: `${name}@1` })
const graph = (...track: Track): ArchitectureGraph => ({ v: 1, id: 'test@1', track })
const split = (left: Track, right: Track, merge = true): Branch => ({
  id: 'decision', kind: 'branch', merge, arms: [{ cond: '确需退款', track: left }, { cond: '其他', track: right }],
})
const parallel = (left: Track, right: Track): Parallel => ({ id: 'parallel', kind: 'parallel', arms: [left, right], join: 'all' })
const agent = (slots: Partial<Agent['slots']>): Agent => ({
  id: 'assistant', kind: 'agent', slots: { runtime: [], tools: [], memory: [], guardrails: [], delegate: [], ...slots },
})
const score = (level: typeof knowledge, draft: ArchitectureGraph) => evaluate(level.ontology, draft, catalog, standard)

describe('评分', () => {
  it('调换检索与引用、审批与退款后，两关都从满分降至硬约束否决', () => {
    const qa = graph(op('retrieve'), op('cite'))
    const refund = graph(op('lookup'), op('approve'), op('refund'))
    expect(score(knowledge, qa).total).toBe(100)
    expect(score(afterSales, refund).total).toBe(100)
    qa.track.reverse()
    const [approval, action] = refund.track.splice(1)
    refund.track.push(action, approval)
    expect(score(knowledge, qa)).toMatchObject({ total: 0, match: [35, 35], confidence: 100, hardConflict: true, passed: false })
    expect(score(afterSales, refund)).toMatchObject({ total: 0, match: [30, 30], confidence: 100, hardConflict: true, passed: false })
  })

  it('支路可绕过审批时，即使汇合后只有一个退款节点也否决', () => {
    const draft = graph(op('lookup'), split([op('approve')], []), op('refund'))
    expect(score(afterSales, draft)).toMatchObject({ total: 0, hardConflict: true, passed: false })
  })

  it('另加一个无需汇合的退款支路也会否决', () => {
    const draft = graph(op('lookup'), split([op('approve'), op('refund')], [], false))
    expect(score(afterSales, draft)).toMatchObject({ total: 100, passed: true })
    const branch = draft.track[1] as Branch
    branch.arms[1].track.push(op('refund', 'bypass'))
    expect(score(afterSales, draft)).toMatchObject({ total: 0, hardConflict: true, passed: false })
  })

  it('制度问答的串行与双路等齐骨架都能按挑战策略拿满分', () => {
    for (const draft of [
      graph(op('retrieve'), op('cite')),
      graph(parallel([op('retrieve', 'policies')], [op('retrieve', 'rules')]), op('cite')),
    ]) {
      expect(evaluate(knowledge.ontology, draft, catalog, knowledge.challenge))
        .toMatchObject({ match: [100, 100], total: 100, confidence: 100, passed: true })
    }
  })

  it('售后的程序链和带查单智能体的分支骨架都能按挑战策略拿满分', () => {
    for (const draft of [
      graph(op('lookup'), op('approve'), op('refund')),
      graph(agent({ runtime: ['langgraph@1'], tools: ['lookup@1'] }), split([op('approve'), op('refund')], [], false)),
    ]) {
      expect(evaluate(afterSales.ontology, draft, catalog, afterSales.challenge))
        .toMatchObject({ total: 100, confidence: 100, passed: true })
    }
  })

  it('堆砌不提分，同分时组件更少优先，复杂度只由策略设限', () => {
    const lean = score(knowledge, graph(op('retrieve'), op('cite')))
    const crowded = graph(op('retrieve'), op('cite'), agent({
      runtime: ['langgraph@1'], memory: ['mem0@1'], guardrails: ['guardrail@1'], tools: ['lookup@1'],
    }))
    const live = score(knowledge, crowded)
    expect(live).toMatchObject({ total: lean.total, confidence: lean.confidence, complexity: { blocks: 3, components: 6, total: 7 } })
    expect(compareScores(lean, live)).toBeLessThan(0)
    expect(evaluate(knowledge.ontology, crowded, catalog, { ...standard, complexityCap: 7 }))
      .toMatchObject({ total: 100, overBudget: false, passed: true })
    expect(evaluate(knowledge.ontology, crowded, catalog, knowledge.challenge))
      .toMatchObject({ total: 0, match: live.match, overBudget: true, passed: false })
  })

  it('仅在智能体内部挂审批和退款时保留上界，前置显式审批后可通关', () => {
    const assistant = agent({ tools: ['approve@1', 'refund@1', 'lookup@1'] })
    expect(score(afterSales, graph(assistant)))
      .toMatchObject({ match: [30, 100], confidence: 30, total: 30, hardConflict: false, passed: false })
    expect(score(afterSales, graph(op('approve'), assistant))).toMatchObject({ total: 100, passed: true })
  })

  it('未核实的能力只计入匹配上界', () => {
    const result = score(knowledge, graph(op('retrieve'), agent({ delegate: ['specialist@1'] })))
    expect(result).toMatchObject({ match: [35, 100], confidence: 35, total: 35, passed: false })
    expect(result.checks[1].state).toBe('unknown')
  })

  it('未汇合分支后的孤立步骤和等不齐的并行后继均不计入评分', () => {
    const end = split([], [], false)
    const drafts = [
      graph(op('lookup'), end, op('approve'), op('refund')),
      graph(op('lookup'), parallel([end], [op('approve')]), op('refund')),
    ]
    for (const draft of drafts) {
      const result = score(afterSales, draft)
      expect(result).toMatchObject({ total: 30, hardConflict: false, passed: false })
      expect(result.checks[1].state).toBe('missing')
    }
  })

  it('互斥组件触发硬约束否决', () => {
    const ontology = structuredClone(knowledge.ontology)
    ontology.constraints.push({
      id: 'exclusive', label: '测试互斥', hard: true, weight: 10, source: { ref: '测试', quote: '两项互斥' },
      rule: { kind: 'forbidTogether', components: ['retrieve@1', 'cite@1'] },
    })
    expect(evaluate(ontology, graph(op('retrieve'), op('cite')), catalog, standard))
      .toMatchObject({ total: 0, confidence: 100, hardConflict: true, passed: false })
  })

  it('评分能在 500 ms 内处理 1000 个结构节点', () => {
    const pairs = Array.from({ length: 333 }, (_, index): Parallel => ({
      id: `group-${index}`, kind: 'parallel', join: 'all',
      arms: [[op('retrieve', `left-${index}`)], [op('retrieve', `right-${index}`)]],
    }))
    const draft = graph(...pairs, op('cite'))
    const start = performance.now()
    const result = score(knowledge, draft)
    const elapsed = performance.now() - start
    expect(result).toMatchObject({ total: 100, complexity: { blocks: 1000 } })
    expect(elapsed).toBeLessThan(500)
  })
})

describe('结构与格式', () => {
  it('从顺序、分支条件、汇合和委派槽推导有向边', () => {
    const draft = graph(
      op('lookup'), split([op('approve')], []),
      agent({ delegate: ['specialist@1'] }), op('refund'),
    )
    const output = deriveGraph(draft)
    expect(output.edges).toEqual(expect.arrayContaining([
      { from: entryId, to: 'lookup', kind: 'flow', condition: undefined },
      { from: 'decision', to: armId('decision', 0), kind: 'flow', condition: '确需退款' },
      { from: armId('decision', 1), to: joinId('decision'), kind: 'flow', condition: undefined },
      { from: 'assistant', to: delegateId('assistant', 0), kind: 'delegate' },
      { from: 'refund', to: exitId, kind: 'flow', condition: undefined },
    ]))
    const order = new Map(output.nodes.map((node, index) => [node.id, index]))
    expect(output.edges.every(edge => order.get(edge.from)! < order.get(edge.to)!)).toBe(true)
    expect(draft).not.toHaveProperty('edges')
  })

  it('校验四份格式，拒绝无来源要求、无效证据链接、重复节点 ID 和倒置区间', () => {
    expect(isOntologyPack(knowledge.ontology)).toBe(true)
    expect(isOntologyPack({ ...knowledge.ontology, constraints: [{ ...knowledge.ontology.constraints[0], source: undefined }] })).toBe(false)
    expect(catalog.every(isComponentEntry)).toBe(true)
    expect(isComponentEntry({ ...catalog[0], evidence: { ...catalog[0].evidence, url: 'example.com' } })).toBe(false)
    expect(isArchitectureGraph(graph(parallel([op('retrieve')], [])))).toBe(true)
    expect(isArchitectureGraph(graph(op('retrieve'), parallel([op('retrieve')], [])))).toBe(false)
    const result = score(knowledge, graph())
    expect(isScoreResult(result)).toBe(true)
    expect(isScoreResult({ ...result, match: [100, 0] })).toBe(false)
  })
})
