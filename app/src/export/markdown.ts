import { slotNames, type ArchitectureGraph, type ComponentEntry, type OntologyPack, type ScoreResult, type Source, type Track } from '../schema'
import { scoreFormat, verdictLabels, type PlayMode } from './summary'
import { currentLanguage, t } from '../i18n'
import type { LayoutRequirement } from '../core/levelScore'

const slots = { runtime: '运行时', tools: '工具', memory: '记忆', guardrails: '护栏', delegate: '委派' }
const plain = (value: string) => value.replace(/\s+/gu, ' ').trim()
  .replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/[\\`*_~[\]#|]/gu, '\\$&')
const formatSource = ({ ref, quote }: Source) => `${plain(ref)} · “${plain(quote)}”`

export function exportMarkdown(
  ontology: OntologyPack, graph: ArchitectureGraph, catalog: readonly ComponentEntry[], result: ScoreResult, mode: PlayMode,
  layout: readonly LayoutRequirement[] = [],
): string {
  const requirements = [...ontology.constraints, ...layout.map(item => ({ ...item, hard: true, note: undefined }))]
  const names = new Map(catalog.map(item => [item.id, item.name]))
  const name = (id: string) => plain(t(names.get(id) ?? id))
  const checks = new Map(result.checks.map(check => [check.id, check]))
  const lines = [
    `# overkill · ${plain(t(ontology.title))}`, '',
    `- ${t(mode === 'challenge' ? '挑战模式' : '常规模式')} · ${t('{0} 分', scoreFormat.format(result.total))} · ${t(result.passed ? '已通关' : '未通关')}`,
    `- ${t('匹配度')} ${result.match.map(value => scoreFormat.format(value) + '%').join('–')} · ${t('证据置信分')} ${scoreFormat.format(result.confidence)}%`,
    `- ${t('复杂度')} ${t('{0}（{1} 个组件）', result.complexity.total, result.complexity.components)}`,
  ]
  if (result.hardConflict) lines.push('- ' + t('硬约束冲突，本次否决。'))
  if (result.overBudget) lines.push('- ' + t('超过挑战复杂度上限。'))
  lines.push('', '## ' + t('需求清单与出处'), '')
  for (const fact of ontology.facts) lines.push(`- ${plain(t(fact.text))}`, `  - ${t('出处')} · ${formatSource(fact.source)}`)
  for (const item of requirements) {
    lines.push(`- ${plain(t(item.label))}${currentLanguage() === 'en' ? ' (' : '（'}${t(item.hard ? '硬性' : '建议')}${currentLanguage() === 'en' ? ', ' : '，'}${t('权重')} ${item.weight}${currentLanguage() === 'en' ? ')' : '）'}`, `  - ${t('出处')} · ${formatSource(item.source)}`)
    if (item.note) lines.push('  - ' + t('适用条件 · {0}', plain(item.note)))
  }
  lines.push('', '## ' + t('架构骨架'), '', '- ' + t('入口'))
  function track(items: Track, depth: number) {
    const indent = '  '.repeat(depth)
    if (!items.length) lines.push(`${indent}- ${t('空轨道')}`)
    items.forEach((block, index) => {
      const prefix = `${indent}- ${index + 1}　`
      if (block.kind === 'op') lines.push(prefix + name(block.component))
      if (block.kind === 'agent') {
        lines.push(prefix + t('智能体'))
        for (const slot of slotNames) {
          if (block.slots[slot].length) lines.push(`${indent}  - ${t(slots[slot])} · ${block.slots[slot].map(name).join(currentLanguage() === 'en' ? ', ' : '、')}`)
        }
      }
      if (block.kind === 'parallel' || block.kind === 'branch') {
        lines.push(prefix + (block.kind === 'parallel' ? `${t('并行')} · ${t('等齐汇合')}` : `${t('分支')} · ${t(block.merge ? '选中支路汇合' : '各支路结束')}`))
        block.arms.forEach((arm, armIndex) => {
          const caption = Array.isArray(arm) ? t('支路 {0}', armIndex + 1) : `${t('分支 {0}', armIndex + 1)} · ${plain(t(arm.cond))}`
          lines.push(`${indent}  - ${caption}`)
          track(Array.isArray(arm) ? arm : arm.track, depth + 2)
        })
      }
    })
  }
  track(graph.track, 1)
  lines.push('- ' + t('结束'), '', '## ' + t('判定与理由'), '')
  for (const item of requirements) {
    const check = checks.get(item.id)
    if (check) lines.push(`- **${t(verdictLabels[check.state])}** · ${plain(t(item.label))}`, `  - ${plain(t(check.reason))}`)
  }
  lines.push('', '## ' + t('待核项'), '')
  for (const item of requirements) {
    if (checks.get(item.id)?.state === 'unknown') lines.push(`- ${plain(t(item.label))} · ${formatSource(item.source)}`)
  }
  for (const source of ontology.review ?? []) lines.push(`- ${t('导入待确认')} · ${formatSource(source)}`)
  if (!lines.at(-1)) lines.push(t('无。'))
  return lines.join('\n') + '\n'
}

