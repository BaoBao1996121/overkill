import { expect, it } from 'vitest'
import { evaluate } from '../core/evaluate'
import { catalog, levels } from '../data'
import type { ArchitectureGraph, Branch, Op } from '../schema'
import { exportMarkdown } from './markdown'
import { scoreFormat, verdictLabels } from './summary'

const op = (id: string): Op => ({ id, kind: 'op', component: `${id}@1` })
const scope = levels[1]
const branch: Branch = {
  id: 'split', kind: 'branch', merge: true,
  arms: [{ cond: '人工复核', track: [op('approve')] }, { cond: '其他情况', track: [] }],
}

it('Markdown 使用同一评分结果、按轨道顺序和嵌套层级展示骨架', () => {
  const draft: ArchitectureGraph = { v: 1, id: 'test', track: [op('lookup'), branch, op('refund')] }
  const result = evaluate(scope.ontology, draft, catalog, scope.challenge)
  expect(result.hardConflict).toBe(true)
  const text = exportMarkdown(scope.ontology, draft, catalog, result, 'challenge')
  expect(text).toContain(`挑战模式 · ${scoreFormat.format(result.total)} 分 · 未通关`)
  expect(text).toContain('证据置信分 100%')
  expect(text).toContain('硬约束冲突，本次否决。')
  expect(text).toContain('  - 1　查单工具\n  - 2　分支 · 选中支路汇合\n    - 分支 1 · 人工复核\n      - 1　人工审批')
  expect(text.indexOf('查单工具')).toBeLessThan(text.indexOf('  - 3　执行资金操作'))
  result.checks.forEach(check => {
    expect(text).toContain(`**${verdictLabels[check.state]}**`)
    expect(text).toContain(check.reason)
  })
  scope.ontology.constraints.forEach(item => expect(text).toContain(`${item.source.ref} · “${item.source.quote}”`))
})

it('Markdown 保留评分待核与导入待确认的出处与片段', () => {
  const ontology = { ...scope.ontology, review: [{ ref: '流程.md · 第 3 行', quote: '另议。' }] }
  const draft: ArchitectureGraph = {
    v: 1, id: 'test-draft', track: [{
      id: 'agent', kind: 'agent', slots: { tools: ['lookup@1', 'approve@1', 'refund@1'], runtime: [], memory: [], guardrails: [], delegate: [] },
    }],
  }
  const result = evaluate(ontology, draft, catalog, { id: 'live@1' })
  const text = exportMarkdown(ontology, draft, catalog, result, 'live')
  expect(result.match).toEqual([30, 100])
  expect(text).toContain('匹配度 30%–100%')
  expect(text).toContain('工具 · 查单工具、人工审批、执行资金操作')
  expect(text).toContain('## 待核项\n\n- 每条退款路径都先通过人工审批')
  expect(text).toContain('导入待确认 · 流程.md · 第 3 行 · “另议。”')
})
