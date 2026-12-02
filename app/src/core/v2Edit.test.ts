import { describe, expect, it } from 'vitest'
import { architectureV2, approachesV2 } from '../dataV2'
import { designError } from '../schema/validateV2'
import type { Design, Step } from '../schema/v2'
import { actionForKey, configureGroup, editHistory, emptyDesign, placeItem, removeItem, type TrackTarget } from './v2Edit'
import { stepsIn, trace } from './v2Tree'
import { makeScorer } from './v2Score'
import { candidateFit } from './v2Candidates'

const [puzzle] = architectureV2.puzzles
const text: Step = { id: 'text', approachId: 'native-text' }
const ocr: Step = { id: 'ocr', approachId: 'ocr', projectId: 'tesseract' }
const format: Step = { id: 'format', approachId: 'structured' }
const sequential = (after?: string): TrackTarget => ({ kind: 'next', track: [], after })
const route = { kind: 'route', field: 'file', values: [['PDF']] } as const
const routed = (a: Design) => placeItem(a, { kind: 'beside', item: text.id }, ocr, 'group',
  { ...route, values: [['PDF']] })!
const valid = (design: Design) => expect(designError(design, puzzle, approachesV2)).toBeUndefined()
const initial = () => placeItem(emptyDesign(), sequential(), text, 'unused')!

describe('统一的画布操作', () => {
  it('Tab 接下步，Enter 同层另起一路，其他键保持约定含义', () => {
    expect(['Tab', 'Enter', 'Backspace', '/', 'Escape'].map(actionForKey))
      .toEqual(['next', 'beside', 'delete', 'search', 'exit'])
    const a = initial()
    expect(placeItem(a, sequential('text'), format, 'unused')!.root.items).toEqual([text, format])
    expect(placeItem(a, { kind: 'beside', item: 'text' }, ocr, 'group')).toBeUndefined()
    const both = placeItem(a, { kind: 'beside', item: 'text' }, ocr, 'group', { kind: 'all' })!
    valid(both)
    expect(trace(both.root, { file: '图片' }).executed).toEqual([text, ocr])
    expect(trace(both.root, { file: '图片' }).predecessors.get('ocr')!.has('text')).toBe(false)
  })

  it('按条件只走一路，未知输入走兜底，再接续汇合后的步骤', () => {
    const design = placeItem(routed(initial()), sequential('group'), format, 'unused')!
    valid(design)
    expect(trace(design.root, { file: 'PDF' }).executed).toEqual([text, format])
    expect(trace(design.root, { file: '未知' }).executed).toEqual([ocr, format])
    expect(makeScorer(puzzle, approachesV2).score(design).passed).toBe(true)
  })

  it('移动会保留记忆绑定并收起空并行路，不能挪进自己的后代', () => {
    const both = placeItem(initial(), { kind: 'beside', item: 'text' }, ocr, 'group', { kind: 'all' })!
    const withMemory = { ...both, memory: { approachId: 'field-table', readAt: 'text', writeAt: 'ocr' } }
    const nested = { kind: 'next', track: [{ group: 'group', lane: 0 }], after: 'text' } as const
    expect(placeItem(withMemory, nested, 'group', 'unused')).toBeUndefined()
    const moved = placeItem(withMemory, nested, 'ocr', 'unused')!
    expect(moved.root.items).toEqual([text, ocr])
    expect(moved.memory).toEqual(withMemory.memory)
    expect(removeItem(moved, text.id)?.memory).toBeUndefined()
    valid({ ...moved, memory: undefined })
  })

  it('支持第三路、两层嵌套和改执行方式，评分边界拒绝第三层', () => {
    const first = routed(initial())
    const parallel = configureGroup(first, 'group', { kind: 'all' })!
    const third = placeItem(parallel, { kind: 'lane', group: 'group' }, format, 'unused', { kind: 'all' })!
    const second = placeItem(third, { kind: 'beside', item: 'text' },
      { ...text, id: 'extra' }, 'sub', { kind: 'all' })!
    valid(third)
    valid(second)
    expect(stepsIn(second.root)).toHaveLength(4)
    const over = placeItem(second, { kind: 'beside', item: 'extra' }, { ...ocr, id: 'too-deep' }, 'deep', { kind: 'all' })!
    expect(designError(over, puzzle, approachesV2)).toBeTruthy()
  })

  it('撤销、重做原子地恢复结构，并用新操作截断重做历史', () => {
    const a = initial()
    const b = routed(a)
    const c = placeItem(b, sequential('group'), format, 'unused')!
    const history = editHistory(a)
    expect(history.commit(b)).toBe(true)
    expect(history.commit(c)).toBe(true)
    expect(history.commit(c)).toBe(false)
    expect(history.undo()).toBe(true)
    expect(history.current).toBe(b)
    expect(history.redo()).toBe(true)
    expect(history.current).toBe(c)
    history.undo()
    history.undo()
    expect(history.current).toBe(a)
    expect(history.commit(removeItem(a, 'text')!)).toBe(true)
    expect(history.canRedo).toBe(false)
    expect(a.root.items).toEqual([text])
  })

  it('候选兼容性用样例的真实前置顺序判定', () => {
    const scorer = makeScorer(puzzle, approachesV2)
    const candidate = puzzle.candidates.find(item => item.approachId === format.approachId)!
    const atStart = placeItem(emptyDesign(), sequential(), format, 'unused')!
    const afterText = placeItem(initial(), sequential(text.id), format, 'unused')!
    expect([...candidateFit(candidate, format.id, atStart, scorer, approachesV2, puzzle.samples).notes])
      .toContain('前面要先提取文字')
    expect(candidateFit(candidate, format.id, afterText, scorer, approachesV2, puzzle.samples).notes.size).toBe(0)
  })
})
