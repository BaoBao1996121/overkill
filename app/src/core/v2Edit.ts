import { isStep, type Design, type Item, type Selection, type Sequence } from '../schema/v2'
import { sequence } from './v2Space'
import { stepsIn } from './v2Tree'

export type TrackAddress = readonly { group: string; lane: number }[]
export type TrackTarget =
  | { kind: 'next'; track: TrackAddress; after?: string }
  | { kind: 'beside'; item: string }
  | { kind: 'lane'; group: string }
export type Target = TrackTarget | { kind: 'runtime' | 'memory' }
export type GroupMode = { kind: 'all' } | { kind: 'route'; field: string; values: string[][] }
export type Group = Exclude<Item, { approachId: string }>

export const emptyDesign = (): Design => ({ v: 2, root: sequence() })
export const lanesOf = (group: Group): Sequence[] => group.kind === 'all'
  ? group.lanes : [...group.cases.map(arm => arm.track), group.fallback]
export const modeOf = (group: Group): GroupMode => group.kind === 'all' ? { kind: 'all' }
  : { kind: 'route', field: group.field, values: group.cases.map(arm => arm.values) }
export const actionForKey = (key: string) => ({ Tab: 'next', Enter: 'beside', Backspace: 'delete',
  '/': 'search', Escape: 'exit' } as const)[key as 'Tab' | 'Enter' | 'Backspace' | '/' | 'Escape']

function locate(track: Sequence, id: string): { track: Sequence; index: number; item: Item } | undefined {
  for (const [index, item] of track.items.entries()) {
    if (item.id === id) return { track, index, item }
    if (isStep(item)) continue
    for (const lane of lanesOf(item)) {
      const result = locate(lane, id)
      if (result) return result
    }
  }
}

function resolve(root: Sequence, address: TrackAddress) {
  let track = root
  for (const { group, lane } of address) {
    const item = track.items.find(item => item.id === group)
    if (!item || isStep(item)) return
    const next = lanesOf(item)[lane]
    if (!next) return
    track = next
  }
  return track
}

function assemble(id: string, lanes: Sequence[], mode: GroupMode): Group | undefined {
  if (mode.kind === 'all') return { id, kind: 'all', join: 'all', lanes }
  if (mode.values.length !== lanes.length - 1 || mode.values.some(values => !values.length)) return
  return { id, kind: 'route', field: mode.field,
    cases: mode.values.map((values, index) => ({ values: [...values], track: lanes[index] })),
    fallback: lanes.at(-1)! }
}

// Prune empty lanes after the whole edit, so moving a sole step between lanes
// does not invalidate the destination or discard its memory binding midway.
function settle(design: Design): Design {
  function compact(track: Sequence): Sequence {
    return sequence(track.items.flatMap((item): Item[] => {
      if (isStep(item)) return [item]
      const lanes = lanesOf(item).map(compact)
      if (item.kind === 'all') {
        const filled = lanes.filter(lane => lane.items.length)
        return filled.length > 1 ? [{ ...item, lanes: filled }] : filled[0]?.items ?? []
      }
      const cases = item.cases.map((arm, index) => ({ ...arm, track: lanes[index] }))
        .filter(arm => arm.track.items.length)
      const fallback = lanes.at(-1)!
      return cases.length ? [{ ...item, cases, fallback }] : fallback.items
    }))
  }
  design.root = compact(design.root)
  if (design.memory) {
    const ids = new Set(stepsIn(design.root).map(item => item.id))
    if (!ids.has(design.memory.readAt) || !ids.has(design.memory.writeAt)) delete design.memory
  }
  return design
}

export function placeItem(design: Design, target: TrackTarget, piece: Item | string, groupId: string,
  mode?: GroupMode): Design | undefined {
  const draft = structuredClone(design)
  const source = typeof piece === 'string' ? locate(draft.root, piece) : undefined
  if (typeof piece === 'string' && !source) return
  const item = source?.item ?? piece as Item
  // Resolve the destination after removal. This also rejects drops inside a moved container.
  if (source) source.track.items.splice(source.index, 1)
  if (target.kind === 'next') {
    const track = resolve(draft.root, target.track)
    if (!track) return
    const index = target.after === undefined ? -1 : track.items.findIndex(item => item.id === target.after)
    if (target.after !== undefined && index < 0) return
    if (source?.track === track && source.index === index + 1) return
    track.items.splice(index + 1, 0, item)
  } else {
    const found = locate(draft.root, target.kind === 'beside' ? target.item : target.group)
    if (!mode || !found || (target.kind === 'lane' && isStep(found.item))) return
    const { track, index, item: anchor } = found
    const lanes = target.kind === 'lane' && !isStep(anchor) ? lanesOf(anchor) : [sequence([anchor])]
    // A new conditional lane goes before the existing fallback.
    const position = target.kind === 'lane' && !isStep(anchor) && anchor.kind === 'route'
      ? lanes.length - 1 : lanes.length
    lanes.splice(position, 0, sequence([item]))
    const group = assemble(target.kind === 'lane' ? anchor.id : groupId, lanes, mode)
    if (!group) return
    track.items[index] = group
  }
  return settle(draft)
}

export function configureGroup(design: Design, id: string, mode: GroupMode): Design | undefined {
  const draft = structuredClone(design)
  const found = locate(draft.root, id)
  if (!found || isStep(found.item)) return
  const group = assemble(id, lanesOf(found.item), mode)
  if (!group) return
  found.track.items[found.index] = group
  return draft
}

export function removeItem(design: Design, id: string): Design | undefined {
  const draft = structuredClone(design)
  const found = locate(draft.root, id)
  if (!found) return
  found.track.items.splice(found.index, 1)
  return settle(draft)
}

export function setFoundation(design: Design, kind: 'runtime' | 'memory', choice?: Selection): Design | undefined {
  if (kind === 'runtime') return { ...design, runtime: choice }
  const first = stepsIn(design.root)[0]
  if (choice && !first) return
  return { ...design, memory: choice && { ...choice,
    readAt: design.memory?.readAt ?? first.id, writeAt: design.memory?.writeAt ?? first.id } }
}

export function editHistory(initial: Design) {
  const past: Design[] = []
  const future: Design[] = []
  let current = initial
  return {
    get current() { return current },
    get canUndo() { return past.length > 0 },
    get canRedo() { return future.length > 0 },
    commit(next: Design) {
      if (JSON.stringify(current) === JSON.stringify(next)) return false
      past.push(current)
      future.length = 0
      current = next
      return true
    },
    undo() {
      const previous = past.pop()
      if (!previous) return false
      future.push(current)
      current = previous
      return true
    },
    redo() {
      const next = future.pop()
      if (!next) return false
      past.push(current)
      current = next
      return true
    },
  }
}
