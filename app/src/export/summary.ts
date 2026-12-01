import { t } from '../i18n'
import type { CheckState, OntologyPack, ScoreResult } from '../schema'
import type { LayoutRequirement } from '../core/levelScore'

export const verdictLabels: Record<CheckState, string> = { satisfied: '满足', unknown: '待核', missing: '缺少', conflict: '冲突' }
export const scoreFormat = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })
export type PlayMode = 'live' | 'challenge'

export function keyTradeoff(ontology: OntologyPack, result: ScoreResult, layout: readonly LayoutRequirement[] = []) {
  if (result.overBudget) return t('挑战复杂度超限，当前共 {0} 点。', result.complexity.total)
  const pairs = result.checks.flatMap(check => {
    const constraint = ontology.constraints.find(item => item.id === check.id) ?? layout.find(item => item.id === check.id)
    return constraint ? [{ check, constraint }] : []
  })
  const hard = (item: OntologyPack['constraints'][number] | LayoutRequirement) => !('hard' in item) || item.hard
  const pick = pairs.find(({ check, constraint }) => check.state === 'conflict' && hard(constraint))
    ?? pairs.find(({ check, constraint }) => check.state !== 'satisfied' && hard(constraint))
    ?? pairs.find(({ constraint }) => constraint.rule.kind === 'before') ?? pairs[0]
  return pick ? `${t(pick.constraint.label)} · ${t(pick.check.reason)}` : t('暂无已确认的取舍。')
}

