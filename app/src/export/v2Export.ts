import { routeLabel, t } from '../i18n'
import { isStep, selectionKey, type Design, type Priority, type Puzzle, type Selection, type Sequence } from '../schema/v2'
import { architectureV2, approachesV2 } from '../dataV2'
import { compareCosts, makeScorer, type Costs, type Score } from '../core/v2Score'
import { mapTrack } from '../core/v2Space'
import { stepsIn, trace } from '../core/v2Tree'
import { displaySelection } from '../core/v2Candidates'
import { designError } from '../schema/validateV2'
import { decodeShare, encodeShare } from './share'

export const projects = new Map(architectureV2.projects.map(project => [project.id, project]))
export const selectionName = (choice: Selection) =>
  displaySelection(choice, approachesV2.get(choice.approachId)!.name, projects)
export const metricNames: Record<Priority, string> = {
  infrastructure: t('基础设施', "Stateful services"), fee: t('单次平均费用', "Average request cost"), latency: t('P95 延迟', "P95 latency"), blocks: t('块数', "Blocks"),
}
const number = new Intl.NumberFormat(t('zh-CN', "en"), { maximumFractionDigits: 5 })
export const metricValue = (key: Priority, value: number) =>
  number.format(value) + { infrastructure: t(' 个服务', " services"), fee: t(' 倍', "\u00d7"), latency: ' ms', blocks: t(' 块', " blocks") }[key]
const prefix = '#design='

export const shareV2 = (base: string, puzzle: Puzzle, design: Design) =>
  encodeShare(base, prefix, { v: 2, puzzleId: puzzle.id, design })
export const isV2Share = (hash: string) => hash.startsWith(prefix)

export async function readV2Share(hash: string) {
  const value = await decodeShare(hash, prefix) as { v?: number; puzzleId?: string; design?: Design } | null
  const puzzle = architectureV2.puzzles.find(item => item.id === value?.puzzleId)
  if (!puzzle || value?.v !== 2 || !value.design || designError(value.design, puzzle, approachesV2)) {
    throw new Error(t('分享链接中的题目或方案无效。', "The shared puzzle or design is invalid."))
  }
  return { puzzle, design: value.design }
}

export function trackLines(track: Sequence, indent = ''): string[] {
  return track.items.flatMap(item => {
    if (isStep(item)) return [indent + '- ' + selectionName(item)]
    const lanes = item.kind === 'all' ? item.lanes.map((track, i) => ({ label: t('第 ' + (i + 1) + ' 路', 'Branch ' + (i + 1)), track }))
      : [...item.cases.map(arm => ({ label: routeLabel(item.field, arm.values), track: arm.track })),
        { label: t('兜底', "Fallback"), track: item.fallback }]
    return [indent + '- ' + (item.kind === 'all' ? t('同时跑，等齐汇合', "Run in parallel, then wait for all") : t('按条件走一路，再汇合', "Choose one branch, then join")),
      ...lanes.flatMap(({ label, track }) => [indent + '  - ' + label + (track.items.length ? '' : t(' · 直接汇合', " \u00b7 Join directly")),
        ...trackLines(track, indent + '    ')])]
  })
}

function changedCosts(before: Costs, after: Costs, puzzle: Puzzle) {
  return puzzle.priorities.flatMap(key => before[key] === after[key] ? []
    : [metricNames[key] + ' ' + metricValue(key, before[key]) + ' → ' + metricValue(key, after[key])]).join(t('、', ', '))
}

export function projectBrief(puzzle: Puzzle, design: Design, score: Score) {
  const scorer = makeScorer(puzzle, approachesV2)
  const steps = stepsIn(design.root)
  const named = new Map(steps.map((step, index) => [step.id, t(`步骤 ${index + 1} · ${selectionName(step)}`, `Step ${index + 1} · ${selectionName(step)}`)]))
  const parts = [...steps.map(step => ({ id: step.id, choice: step, title: named.get(step.id)! })),
    ...(design.runtime ? [{ id: '$runtime', choice: design.runtime, title: t('运行时 · ', "Runtime \u00b7 ") + selectionName(design.runtime) }] : []),
    ...(design.memory ? [{ id: '$memory', choice: design.memory, title: t('记忆 · ', "Memory \u00b7 ") + selectionName(design.memory) }] : [])]
  const traces = new Map(puzzle.samples.map(sample => [sample.id, new Set(trace(design.root, sample.facts).executed.map(step => step.id))]))
  const lines = [
    t('# 立项清单 · ', "# Architecture brief \u00b7 ") + puzzle.title, '', t('行业 · ', "Industry \u00b7 ") + puzzle.industry, '',
    ...puzzle.facts.map(fact => '- ' + fact), '', t('## 流程', "## Flow"), '', t('- 输入', "- Input"), ...trackLines(design.root), t('- 输出', "- Output"), '',
    ...(design.memory ? [t('- 读记忆 · ', "- Read memory before \u00b7 ") + named.get(design.memory.readAt), t('- 写记忆 · ', "- Write memory after \u00b7 ") + named.get(design.memory.writeAt), ''] : []),
    t('## 验收结果', "## Acceptance results"), '', score.passed ? t('全部边界样例通过。', "Every test case passed.") : t('尚有边界样例未通过。', "Some test cases failed."), '',
    ...puzzle.priorities.map(key => '- ' + metricNames[key] + ' · ' + metricValue(key, score.costs[key])),
    ...score.failures.map(sample => '- ' + sample.label + ' · ' + sample.reasons.join(' ')),
  ]
  for (const { id, choice, title } of parts) {
    const approach = approachesV2.get(choice.approachId)!
    const capabilities = scorer.profile(choice).capabilities
    const useful = puzzle.samples.filter(sample => {
      const ran = traces.get(sample.id)!
      return (id === '$runtime' || (id === '$memory'
        ? ran.has(design.memory!.readAt) || ran.has(design.memory!.writeAt) : ran.has(id)))
        && sample.requires.some(cap => capabilities.has(cap))
    })
    const alternatives = puzzle.candidates.filter(candidate => selectionKey(candidate) !== selectionKey(choice)
      && approachesV2.get(candidate.approachId)?.category === approach.category)
      .map(({ approachId, projectId }) => {
        const replacement = { approachId, ...(projectId ? { projectId } : {}) }
        const swapped = id === '$runtime' ? { ...design, runtime: replacement }
          : id === '$memory' ? { ...design, memory: { ...design.memory!, ...replacement, projectId } }
            : { ...design, root: mapTrack(design.root, item => item.id === id ? { id, ...replacement } : item) }
        return { replacement, verdict: scorer.evaluate(swapped) }
      })
      .sort((a, b) => Number(b.verdict.passed) - Number(a.verdict.passed)
        || a.verdict.failures.length - b.verdict.failures.length || compareCosts(a.verdict.costs, b.verdict.costs, puzzle.priorities))
    const alternative = alternatives[0]
    const deletion = score.deletions.find(change => change.id === id)
    const related = (choice.projectId ? [choice.projectId] : approach.projectIds).flatMap(id => projects.get(id) ?? [])
    lines.push('', '## ' + title, '', t('- 选型理由 · ', "- Why this approach \u00b7 ") + approach.fit,
      t('- 本题覆盖 · ', "- Cases covered \u00b7 ") + (useful.map(sample => sample.label).join(t('、', ', ')) || t('未覆盖题面要求的能力', "No required capability covered")),
      t('- 短板 · ', "- Trade-off \u00b7 ") + approach.avoid)
    if (alternative) {
      const { replacement, verdict } = alternative
      const outcome = verdict.passed ? t('全部通过', "Every case passes") : verdict.failures.map(failure =>
        failure.label + t('（', ' (') + failure.reasons.join(' ') + t('）', ')')).join(t('、', ', '))
      lines.push(t('- 换成 ', "- If you switch to ") + selectionName(replacement) + ' · ' + outcome + t('。', '. ')
        + (changedCosts(score.costs, verdict.costs, puzzle) || t('四项计分成本相同。', "All four cost metrics stay the same.")))
    }
    if (deletion) lines.push(t('- 移除此项 · ', "- If you remove this \u00b7 ") + (deletion.failures.length
      ? deletion.failures.map(sample => sample.label + t('（', ' (') + sample.share + t('%）', '%)')).join(t('、', ', ')) + t('会失败。', " would fail.")
      : deletion.removable ? t('仍能通过，而且成本更低。', "All cases still pass at a lower cost.") : t('仍能通过。', "All cases still pass.")))
    lines.push(t('- 开源项目 · ', "- Open-source projects \u00b7 ") + (related.map(project =>
      '[' + project.name + '](' + (project.repository ?? project.evidence.evidence_url) + ')'
      + (project.verified ? '' : t('（待核）', " (unverified)"))).join(t('、', ', ')) || t('可自建，目录中暂无关联项目。', "Can be implemented in-house. The catalog has no linked project.")),
    t('- [选型依据](', "- [Approach evidence](") + approach.evidence.evidence_url + t(') · 核验于 ', ") \u00b7 checked on ") + approach.evidence.checkedAt)
  }
  return lines.join('\n') + '\n'
}
