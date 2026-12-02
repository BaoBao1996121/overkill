import { routeLabel, t } from '../i18n'
import { isStep, selectionKey, type Design, type Route, type Sample, type Selection, type Sequence, type Step } from '../schema/v2'

export const stepsIn = (track: Sequence): Step[] => track.items.flatMap((item): Step[] =>
  isStep(item) ? [item] : item.kind === 'all' ? item.lanes.flatMap(stepsIn)
    : [...item.cases.flatMap(arm => stepsIn(arm.track)), ...stepsIn(item.fallback)])

export function routeTrack(node: Route, facts: Sample['facts']): Sequence {
  return node.cases.find(arm => arm.values.includes(facts[node.field]))?.track ?? node.fallback
}

// A sequence returns all completed steps. Each parallel lane gets the same
// predecessors and the following step sees the union only after the join.
export function trace(track: Sequence, facts: Sample['facts']) {
  const predecessors = new Map<string, ReadonlySet<string>>()
  const executed: Step[] = []
  function walk(lane: Sequence, incoming: ReadonlySet<string>): Set<string> {
    const completed = new Set(incoming)
    for (const item of lane.items) {
      if (isStep(item)) {
        predecessors.set(item.id, new Set(completed))
        executed.push(item)
        completed.add(item.id)
      } else {
        const lanes = item.kind === 'all' ? item.lanes : [routeTrack(item, facts)]
        const ends = lanes.map(child => walk(child, completed))
        for (const end of ends) for (const id of end) completed.add(id)
      }
    }
    return completed
  }
  walk(track, new Set())
  return { executed, predecessors }
}

export function designKey(design: Design): string {
  const key = (choice: Selection | undefined) => choice ? selectionKey(choice) : null
  const track = ({ items }: Sequence): string => JSON.stringify(items.map(item => {
    if (isStep(item)) return [selectionKey(item), design.memory?.readAt === item.id, design.memory?.writeAt === item.id]
    if (item.kind === 'all') return ['all', item.lanes.map(track).sort()]
    return ['route', item.field, item.cases.map(arm => JSON.stringify([[...arm.values].sort(), track(arm.track)])).sort(),
      track(item.fallback)]
  }))
  return JSON.stringify([key(design.runtime), key(design.memory), track(design.root)])
}

export interface Deletion {
  id: string
  label: string
  design: Design
}

// Collapse containers with a single remaining lane. An empty route fallback
// still handles unrecognized input.
export function deletions(design: Design): Deletion[] {
  const changes: Deletion[] = []
  if (design.runtime) changes.push({ id: '$runtime', label: t('运行时底座', "Runtime"), design: { ...design, runtime: undefined } })
  if (design.memory) changes.push({ id: '$memory', label: t('记忆底座', "Memory"), design: { ...design, memory: undefined } })
  function remove(root: Sequence, id: string): Sequence {
    return { kind: 'seq', items: root.items.flatMap((item): Sequence['items'] => {
      if (item.id === id) return []
      if (isStep(item)) return [item]
      if (item.kind === 'all') {
        const lanes = item.lanes.flatMap((child, index) => id === `${item.id}:lane:${index}` ? [] : [remove(child, id)])
          .filter(child => child.items.length)
        return lanes.length > 1 ? [{ ...item, lanes }] : lanes[0]?.items ?? []
      }
      const cases = item.cases.flatMap((arm, index) =>
        id === `${item.id}:case:${index}` ? [] : [{ ...arm, track: remove(arm.track, id) }])
        .filter(arm => arm.track.items.length)
      const fallback = id === `${item.id}:fallback` ? { kind: 'seq' as const, items: [] } : remove(item.fallback, id)
      return cases.length ? [{ ...item, cases, fallback }] : fallback.items
    }) }
  }
  function add(id: string, label: string) {
    const root = remove(design.root, id)
    const surviving = new Set(stepsIn(root).map(step => step.id))
    const memory = design.memory && surviving.has(design.memory.readAt) && surviving.has(design.memory.writeAt)
      ? design.memory : undefined
    changes.push({ id, label, design: { ...design, root, memory } })
  }
  function visit(track: Sequence) {
    for (const item of track.items) {
      add(item.id, isStep(item) ? item.approachId : item.kind === 'all' ? t('并行组', "Parallel group") : t('条件组', "Conditional group"))
      if (isStep(item)) continue
      if (item.kind === 'all') item.lanes.forEach((lane, index) => {
        add(`${item.id}:lane:${index}`, t(`并行第 ${index + 1} 路`, `Parallel branch ${index + 1}`))
        visit(lane)
      })
      else {
        item.cases.forEach(({ values, track }, index) => {
          add(`${item.id}:case:${index}`, routeLabel(item.field, values))
          visit(track)
        })
        if (item.fallback.items.length) add(`${item.id}:fallback`, t('兜底', "Fallback"))
        visit(item.fallback)
      }
    }
  }
  visit(design.root)
  return changes
}
