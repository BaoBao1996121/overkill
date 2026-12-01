import type { ScoreResult } from '../schema'

export function challengeAward(result: ScoreResult, minimum?: number) {
  const gap = minimum === undefined ? undefined : result.complexity.total - minimum
  const stars = !result.passed ? 0 : gap === 0 ? 3 : gap === 1 ? 2 : 1
  return { stars, title: ['待通关', '架构学徒', '积木巧匠', '大道至简'][stars], overkill: gap !== undefined && gap >= 3 }
}
