export interface Source {
  ref: string
  quote: string
  context?: string
}

export type Rule =
  | { kind: 'has'; capability: string }
  | { kind: 'before'; first: string; then: string }
  | { kind: 'forbidTogether'; components: [string, string] }

export interface OntologyPack {
  v: 1
  id: string
  title: string
  facts: { id: string; text: string; source: Source }[]
  constraints: { id: string; label: string; hard: boolean; weight: number; rule: Rule; source: Source; note?: string }[]
  review?: Source[]
  entities?: { kind: 'role' | 'object'; label: string; source: Source }[]
}

export const slotNames = ['runtime', 'tools', 'memory', 'guardrails', 'delegate'] as const
export type SlotName = (typeof slotNames)[number]
export type Placement = 'op' | SlotName

export const componentCategories = [
  'step', 'orchestration', 'agent-sdk', 'memory', 'retrieval',
  'tool-protocol', 'guardrail', 'evaluation', 'observability',
] as const
export type ComponentCategory = (typeof componentCategories)[number]

export interface ComponentEntry {
  v: 1
  id: string
  name: string
  description?: string
  summary?: string
  placements: Placement[]
  capabilities: string[]
  triggers?: Record<string, string[]>
  evidence: { url: string; note: string; verified: boolean }
}

export interface CatalogEntry extends ComponentEntry {
  category: ComponentCategory
  summary: string
  fit: string[]
  avoid: string[]
  pairs: string[]
  conflicts: string[]
  complexity: 1 | 2 | 3 | 4 | 5
  triggers: Record<string, string[]>
  evidence: ComponentEntry['evidence'] & {
    repository: string | null
    license: string | null
    licenseUrl: string | null
    release: { version: string | null; publishedAt: string | null; url: string } | null
    stars: number | null
    checkedAt: string
  }
}

export type Track = Block[]
export type Op = { kind: 'op'; id: string; component: string }
export type AgentSlots = Record<SlotName, string[]>
export type Agent = { kind: 'agent'; id: string; slots: AgentSlots }
export type Parallel = { kind: 'parallel'; id: string; arms: [Track, Track]; join: 'all' }
export type Branch = {
  kind: 'branch'
  id: string
  arms: [{ cond: string; track: Track }, { cond: string; track: Track }]
  merge: boolean
}
export type Block = Op | Agent | Parallel | Branch

export interface ArchitectureGraph {
  v: 1
  id: string
  track: Track
}

export const checkStates = ['satisfied', 'unknown', 'missing', 'conflict'] as const
export type CheckState = (typeof checkStates)[number]

export interface ScoreResult {
  v: 1
  caseId: string
  graphId: string
  policyId: string
  checks: { id: string; state: CheckState; reason: string }[]
  match: [number, number]
  confidence: number
  complexity: { blocks: number; components: number; total: number }
  total: number
  hardConflict: boolean
  overBudget: boolean
  passed: boolean
}

export interface Policy {
  id: string
  complexityCap?: number
}
