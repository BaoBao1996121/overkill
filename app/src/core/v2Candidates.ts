import { t } from '../i18n'
import { capabilityNames, selectionKey, type Approach, type Candidate, type Design, type Sample, type Selection } from '../schema/v2'
import { trace } from './v2Tree'
import type { makeScorer } from './v2Score'

type Scorer = ReturnType<typeof makeScorer>

export function candidateFit(candidate: Candidate, id: string | 'runtime' | 'memory', draft: Design,
  scorer: Scorer, approaches: ReadonlyMap<string, Approach>, samples: Sample[]) {
  const profile = scorer.profile(candidate)
  const category = profile.category
  const notes = new Set<string>()
  const useful = new Set<string>()
  const reached = new Set<string>()
  for (const sample of samples) {
    const flow = trace(draft.root, sample.facts)
    const ids = new Set(flow.executed.map(step => step.id))
    const runs = category === 'runtime' || (category === 'memory'
      ? draft.memory && (ids.has(draft.memory.readAt) || ids.has(draft.memory.writeAt)) : ids.has(id))
    if (!runs) continue
    reached.add(sample.id)
    if (sample.requires.some(cap => profile.capabilities.has(cap))) useful.add(sample.id)
    for (const cap of sample.forbids ?? []) if (profile.capabilities.has(cap)) {
      notes.add(t(`「${sample.label}」不能执行这项操作`,
        `$${sample.label} must skip this operation`))
    }
    for (const [first, then] of sample.before ?? []) {
      if (!profile.capabilities.has(then) || category === 'runtime' || category === 'memory') continue
      if (!flow.executed.some(step => flow.predecessors.get(id)?.has(step.id)
        && approaches.get(step.approachId)?.capabilities[first])) notes.add(t(`前面要先${capabilityNames[first]}`, `An earlier step must ${capabilityNames[first]}`))
    }
  }
  if (!reached.size) notes.add(t('没有边界样例会走到这里', "No test case reaches this spot"))
  if (reached.size && !useful.size) notes.add(t('这一路的样例没有要求它提供的能力', "The cases on this path do not need this approach"))
  const result = scorer.evaluate(draft)
  return { notes, result, useful, reached, key: selectionKey(candidate) }
}

export function costWarnings(before: ReturnType<Scorer['evaluate']>, after: ReturnType<Scorer['evaluate']>) {
  const failures = new Map(before.failures.map(sample => [sample.id, sample.reasons]))
  return after.failures.flatMap(sample => sample.reasons.filter(reason =>
    /超过预算|超过容量|超过 \d+ ms|above the .*budget|above the .*limit|above its capacity/u.test(reason) && !failures.get(sample.id)?.includes(reason)))
}

export function displaySelection(choice: Selection, generic: string, projects: ReadonlyMap<string, { name: string }>) {
  return choice.projectId ? `${generic} · ${projects.get(choice.projectId)?.name ?? choice.projectId}` : generic
}
