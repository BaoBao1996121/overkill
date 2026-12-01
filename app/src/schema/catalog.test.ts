import { describe, expect, it } from 'vitest'
import { catalog } from '../data'
import { componentCategories } from './index'
import { isCatalogEntry, isComponentEntry } from './validate'

describe('组件目录', () => {
  const component = catalog.find(entry => entry.id === 'langgraph@1')!

  it('覆盖全部类别且保留关卡和旧草稿引用的积木', () => {
    expect(new Set(catalog.map(entry => entry.category))).toEqual(new Set(componentCategories))
    expect(catalog.map(entry => entry.id)).toEqual(expect.arrayContaining([
      'retrieve@1', 'cite@1', 'lookup@1', 'approve@1', 'refund@1', 'refund-advice@1',
      'langgraph@1', 'mem0@1', 'guardrail@1', 'specialist@1',
    ]))
    expect(catalog.every(isCatalogEntry)).toBe(true)
  })

  it('拒绝未知类别、非整数复杂度、无中英文对照和矛盾的组件关系', () => {
    const other = 'approve@1'
    const changes = [
      { category: 'other' }, { complexity: 0 }, { complexity: 2.5 }, { complexity: 6 },
      { summary: 'English only' }, { fit: [] }, { avoid: [' '] },
      { pairs: [component.id] }, { pairs: [other], conflicts: [other] },
      { triggers: { state: ['state management'] } }, { triggers: { state: ['状态管理'] } },
    ]
    for (const change of changes) expect(isCatalogEntry({ ...component, ...change })).toBe(false)
  })

  it('校验来源链接、日期与核验状态，允许以 null 记录未知元数据', () => {
    const valid = component.evidence
    const changes = [
      { stars: -1 }, { checkedAt: '2026-11-31' }, { release: { ...valid.release, publishedAt: '2026-12-02' } },
      { release: { ...valid.release, version: null, publishedAt: null } },
      { licenseUrl: 'http://example.com/' }, { stars: null }, { release: null },
    ]
    for (const change of changes) expect(isCatalogEntry({ ...component, evidence: { ...valid, ...change } })).toBe(false)
    expect(isCatalogEntry({ ...component, evidence: { ...valid, release: null, stars: null, verified: false } })).toBe(true)
    const dateOnly = { ...valid, release: { ...valid.release, version: null } }
    expect(isCatalogEntry({ ...component, evidence: dateOnly })).toBe(true)
  })

  it('基础组件格式仍接受已有的 v1 条目', () => {
    expect(isComponentEntry({
      v: 1, id: 'legacy@1', name: '旧版积木', description: '旧版描述',
      placements: ['op'], capabilities: ['retrieve'],
      evidence: { url: 'https://example.com/', note: '原始证据', verified: true },
    })).toBe(true)
  })
})
