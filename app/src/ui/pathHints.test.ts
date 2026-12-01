import { expect, it } from 'vitest'
import { deriveGraph, armId, joinId } from '../core/deriveGraph'
import { evaluate } from '../core/evaluate'
import { catalog, levels } from '../data'
import type { ArchitectureGraph, Op } from '../schema'
import { edgeKey, pathHints } from './pathHints'

const afterSales = levels[1]
const [advice, execution] = afterSales.variants!.map(item => item.ontology)
const op = (id: string): Op => ({ id, kind: 'op', component: `${id}@1` })
const entries = new Map(catalog.map(item => [item.id, item]))
const policy = { id: 'live@1' }

it('同一轨道换题面后实时改变评分，建议方案中混入执行工具触发冲突', () => {
  const graph: ArchitectureGraph = { v: 1, id: 'test', track: [op('lookup'), op('refund-advice')] }
  expect(evaluate(advice, graph, catalog, policy)).toMatchObject({ total: 100, passed: true })
  expect(evaluate(execution, graph, catalog, policy)).toMatchObject({ total: 30, passed: false })
  graph.track.push(op('refund'))
  expect(evaluate(advice, graph, catalog, policy)).toMatchObject({ hardConflict: true })
  expect(evaluate(execution, graph, catalog, policy)).toMatchObject({ hardConflict: true })
})

it('只高亮缺审批的支路和后续退款，审批完备后清除提示', () => {
  const graph: ArchitectureGraph = {
    v: 1, id: 'test', track: [op('lookup'), {
      id: 'split', kind: 'branch', merge: true,
      arms: [{ cond: '有审批', track: [op('approve')] }, { cond: '没有审批', track: [] }],
    }, op('refund')],
  }
  const getHints = () => pathHints(execution, evaluate(execution, graph, catalog, policy), deriveGraph(graph), entries)
  const hints = getHints()
  expect(hints.sources).toEqual(new Set(['approve']))
  expect(hints.targets).toEqual(new Set(['refund']))
  expect(hints.routes).toContain(edgeKey(armId('split', 1), joinId('split')))
  expect(hints.routes).not.toContain(edgeKey('approve', joinId('split')))
  graph.track.splice(1, 0, { ...op('approve'), id: 'shared-approval' })
  expect(getHints().routes.size).toBe(0)
})
