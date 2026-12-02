import approachData from '../data/approaches.v2.json'
import projectData from '../data/projects.v2.json'
import puzzleData from '../data/puzzles.v2.json'
import { readV2Data } from './schema/validateV2'
import { isEnglish } from './i18n'

const sources = [approachData, projectData, puzzleData]
if (!sources.every(source => source.v === 2)) throw new Error('v2 数据文件版本不一致。')

const data = readV2Data({
  v: 2, approaches: approachData.approaches, projects: projectData.projects, puzzles: puzzleData.puzzles,
})
export const architectureV2 = isEnglish ? {
  ...data,
  approaches: data.approaches.map(approach => ({ ...approach, ...approach.en })),
  puzzles: data.puzzles.map(({ en, ...puzzle }) => ({
    ...puzzle, en, title: en.title, industry: en.industry, change: en.change, facts: en.facts,
    example: en.example, assumptions: en.assumptions,
    redlines: { ...puzzle.redlines, knowledgeUpdates: en.knowledgeUpdates },
    samples: puzzle.samples.map(sample => ({ ...sample, label: sample.labelEn })),
  })),
} : data
export const approachesV2 = new Map(architectureV2.approaches.map(approach => [approach.id, approach]))
