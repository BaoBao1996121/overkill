import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { catalog } from './data'
import type { ArchitectureGraph } from './schema'
import { restoreDraft, saveDraft, storagePrefix } from './storage'

let store: Map<string, string>
beforeEach(() => {
  store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
})
afterEach(() => vi.unstubAllGlobals())

it('按关卡恢复草稿并保留嵌套分支、条件和槽位', () => {
  const graph: ArchitectureGraph = {
    v: 1, id: 'source-draft', track: [{
      id: 'split', kind: 'branch', merge: false, arms: [
        { cond: '要查订单', track: [{ id: 'step', kind: 'op', component: 'lookup@1' }] },
        { cond: '其他情况', track: [{
          id: 'agent', kind: 'agent', slots: { tools: [], runtime: ['langgraph@1'], memory: [], guardrails: [], delegate: [] },
        }] },
      ],
    }],
  }
  expect(saveDraft('source', graph)).toBe(true)
  expect(restoreDraft('source', catalog)).toEqual({ value: graph })
  expect(restoreDraft('other', catalog).value.track).toEqual([])
})

it('仅丢弃格式不兼容的那关草稿，提示一次', () => {
  saveDraft('other', { v: 1, id: 'other-draft', track: [{ id: 'lookup', kind: 'op', component: 'lookup@1' }] })
  const key = storagePrefix + 'draft:old'
  store.set(key, '{ "v": 2, "id": "old-draft", "track": [] }')
  expect(restoreDraft('old', catalog)).toMatchObject({ value: { v: 1, track: [] }, notice: expect.stringContaining('已丢弃') })
  expect(store.has(key)).toBe(false)
  expect(restoreDraft('old', catalog).notice).toBeUndefined()
  expect(restoreDraft('other', catalog).value.track).toHaveLength(1)
})
